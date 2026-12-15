"""
Provider adapters: live model discovery and LangChain chat-model construction.

Supported providers
- groq        hosted open-source models (GPT-OSS, Qwen, Kimi, Llama …)
- openai      GPT models
- anthropic   Claude models
- google      Gemini models
- openrouter  hundreds of open-source models (free ones are tagged)
- ollama      models running locally on this computer
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field

import httpx
from langchain_core.language_models.chat_models import BaseChatModel

from app.config import get_settings
from app.llm.catalog import is_chat_model
from app.store import secrets

logger = logging.getLogger(__name__)

PROVIDER_LABELS = {
    "groq": "Groq",
    "openai": "OpenAI",
    "anthropic": "Anthropic",
    "google": "Google Gemini",
    "openrouter": "OpenRouter",
    "ollama": "Ollama (local)",
}


@dataclass
class DiscoveredModel:
    provider: str
    model: str
    free: bool = False
    context_k: int | None = None


@dataclass
class ProviderStatus:
    provider: str
    label: str
    configured: bool
    reachable: bool
    error: str = ""
    models: list[DiscoveredModel] = field(default_factory=list)


async def _get_json(client: httpx.AsyncClient, url: str, **kw) -> dict:
    r = await client.get(url, **kw)
    r.raise_for_status()
    return r.json()


async def discover(provider: str) -> ProviderStatus:
    """Ask a provider which models this key can use right now."""
    key = secrets.get_key(provider)
    status = ProviderStatus(provider, PROVIDER_LABELS[provider], configured=bool(key), reachable=False)
    if not key:
        return status

    models: list[DiscoveredModel] = []
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            if provider == "groq":
                data = await _get_json(client, "https://api.groq.com/openai/v1/models",
                                       headers={"Authorization": f"Bearer {key}"})
                for m in data.get("data", []):
                    if m.get("active", True):
                        ctx = m.get("context_window")
                        models.append(DiscoveredModel("groq", m["id"], free=True,
                                                      context_k=(ctx // 1000) if ctx else None))
            elif provider == "openai":
                data = await _get_json(client, "https://api.openai.com/v1/models",
                                       headers={"Authorization": f"Bearer {key}"})
                for m in data.get("data", []):
                    mid = m["id"]
                    if mid.startswith(("gpt-", "o1", "o3", "o4", "o5")):
                        models.append(DiscoveredModel("openai", mid))
            elif provider == "anthropic":
                data = await _get_json(client, "https://api.anthropic.com/v1/models?limit=100",
                                       headers={"x-api-key": key, "anthropic-version": "2023-06-01"})
                for m in data.get("data", []):
                    models.append(DiscoveredModel("anthropic", m["id"]))
            elif provider == "google":
                data = await _get_json(client,
                                       "https://generativelanguage.googleapis.com/v1beta/models",
                                       params={"pageSize": 1000}, headers={"x-goog-api-key": key})
                for m in data.get("models", []):
                    if "generateContent" in m.get("supportedGenerationMethods", []):
                        mid = m["name"].removeprefix("models/")
                        if mid.startswith("gemini"):
                            ctx = m.get("inputTokenLimit")
                            models.append(DiscoveredModel("google", mid,
                                                          context_k=(ctx // 1000) if ctx else None))
            elif provider == "openrouter":
                data = await _get_json(client, "https://openrouter.ai/api/v1/models",
                                       headers={"Authorization": f"Bearer {key}"})
                for m in data.get("data", []):
                    pricing = m.get("pricing", {})
                    free = str(pricing.get("prompt", "1")) in ("0", "0.0") and str(
                        pricing.get("completion", "1")) in ("0", "0.0")
                    ctx = m.get("context_length")
                    models.append(DiscoveredModel("openrouter", m["id"], free=free,
                                                  context_k=(ctx // 1000) if ctx else None))
            elif provider == "ollama":
                base = key.rstrip("/")
                data = await _get_json(client, f"{base}/api/tags")
                for m in data.get("models", []):
                    models.append(DiscoveredModel("ollama", m["name"], free=True))
        status.reachable = True
    except httpx.HTTPStatusError as e:
        code = e.response.status_code
        status.error = "Invalid or expired API key" if code in (401, 403) else f"HTTP {code}"
    except httpx.HTTPError as e:
        status.error = "Not reachable" if provider == "ollama" else f"Network error: {type(e).__name__}"
    except Exception as e:  # noqa: BLE001 - never let one provider break discovery
        status.error = str(e)[:200]

    status.models = [m for m in models if is_chat_model(m.model)]
    return status


def _no_temperature(provider: str, model: str) -> bool:
    """Reasoning models that reject a custom temperature."""
    m = model.lower()
    return provider == "openai" and (m.startswith(("o1", "o3", "o4", "o5")) or m.startswith("gpt-5"))


def build_chat_model(provider: str, model: str, *, temperature: float | None = None,
                     max_tokens: int = 8000, omit_temperature: bool = False) -> BaseChatModel:
    """Create a LangChain chat model for a provider/model pair."""
    s = get_settings()
    key = secrets.get_key(provider)
    temp = s.temperature if temperature is None else temperature
    kw: dict = {}
    if not (omit_temperature or _no_temperature(provider, model)):
        kw["temperature"] = temp
    timeout = s.llm_timeout_seconds

    if provider == "groq":
        from langchain_groq import ChatGroq
        return ChatGroq(model=model, api_key=key, max_tokens=max_tokens, timeout=timeout, max_retries=1, **kw)
    if provider == "openai":
        from langchain_openai import ChatOpenAI
        return ChatOpenAI(model=model, api_key=key, max_completion_tokens=max_tokens, timeout=timeout,
                          max_retries=1, **kw)
    if provider == "anthropic":
        from langchain_anthropic import ChatAnthropic
        return ChatAnthropic(model=model, api_key=key, max_tokens=max_tokens, timeout=timeout,
                             max_retries=1, **kw)
    if provider == "google":
        from langchain_google_genai import ChatGoogleGenerativeAI
        return ChatGoogleGenerativeAI(model=model, google_api_key=key, max_output_tokens=max_tokens,
                                      timeout=timeout, max_retries=1, **kw)
    if provider == "openrouter":
        from langchain_openai import ChatOpenAI
        return ChatOpenAI(model=model, api_key=key, base_url="https://openrouter.ai/api/v1",
                          max_completion_tokens=max_tokens, timeout=timeout, max_retries=1, **kw)
    if provider == "ollama":
        from langchain_ollama import ChatOllama
        ctx = s.ollama_num_ctx
        return ChatOllama(model=model, base_url=key or s.ollama_base_url, num_ctx=ctx,
                          num_predict=min(max_tokens, ctx // 2), **kw)
    raise ValueError(f"Unsupported provider: {provider}")
