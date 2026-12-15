"""
Run one LLM call for a pipeline role, using the Model Scout's ranked chain:
primary model first, then fallbacks. Streams progress, records metrics.
"""

from __future__ import annotations

import logging
import re
import time
from dataclasses import dataclass
from typing import Awaitable, Callable

from langchain_core.messages import BaseMessage

from app.llm.providers import build_chat_model
from app.llm.scout import Candidate, Selection
from app.store import db

logger = logging.getLogger(__name__)

# (chars so far, the latest stretch of streamed text)
STREAM_TAIL = 6000
ProgressFn = Callable[[int, str], Awaitable[None]]

# Roughly 4 characters per token; good enough for budgeting.
CHARS_PER_TOKEN = 4


@dataclass
class LLMResult:
    text: str
    provider: str
    model: str
    latency: float
    input_tokens: int
    output_tokens: int
    fallback_used: bool

    def metrics(self) -> dict:
        return {
            "provider": self.provider,
            "model": self.model,
            "latency": round(self.latency, 2),
            "input_tokens": self.input_tokens,
            "output_tokens": self.output_tokens,
            "fallback_used": self.fallback_used,
        }


class AllModelsFailed(RuntimeError):
    pass


def trim_to_budget(messages: list[BaseMessage], max_input_tokens: int) -> list[BaseMessage]:
    """Keep the system message and the newest messages that fit the token budget."""
    budget = max_input_tokens * CHARS_PER_TOKEN
    total = sum(len(str(m.content)) for m in messages)
    if total <= budget or len(messages) < 2:
        return messages
    head = [messages[0]] if messages[0].type == "system" else []
    budget -= sum(len(str(m.content)) for m in head)
    tail: list[BaseMessage] = []
    for m in reversed(messages[len(head):]):
        size = len(str(m.content))
        if size > budget:
            break
        tail.insert(0, m)
        budget -= size
    if not tail:  # always keep the latest message, even if trimmed
        last = messages[-1].model_copy()
        last.content = "…" + str(last.content)[-max(budget, 2000):]
        tail = [last]
    return head + tail


async def _stream_once(c: Candidate, messages: list[BaseMessage], max_tokens: int,
                       temperature: float | None, on_progress: ProgressFn | None,
                       omit_temperature: bool = False) -> tuple[str, int, int]:
    llm = build_chat_model(c.provider, c.model, max_tokens=max_tokens, temperature=temperature,
                           omit_temperature=omit_temperature)
    parts: list[str] = []
    usage_in = usage_out = 0
    last_emit = 0.0
    async for chunk in llm.astream(messages):
        content = chunk.content
        if isinstance(content, list):  # Anthropic/Gemini block format
            content = "".join(b.get("text", "") if isinstance(b, dict) else str(b) for b in content)
        if content:
            parts.append(content)
        um = getattr(chunk, "usage_metadata", None)
        if um:
            usage_in = max(usage_in, um.get("input_tokens", 0) or 0)
            usage_out = max(usage_out, um.get("output_tokens", 0) or 0)
        if on_progress and time.monotonic() - last_emit > 0.25:
            last_emit = time.monotonic()
            await on_progress(sum(len(p) for p in parts), "".join(parts[-3000:])[-STREAM_TAIL:])
    text = "".join(parts)
    if not usage_in:
        usage_in = sum(len(str(m.content)) for m in messages) // CHARS_PER_TOKEN
    if not usage_out:
        usage_out = len(text) // CHARS_PER_TOKEN
    return text, usage_in, usage_out


# Providers whose account is out of credit or whose key was rejected. Skipping them saves a
# failing request on every later call of the run (and of the next runs) for a while.
_blocked: dict[str, float] = {}
_BLOCK_SECONDS = 900
_ACCOUNT_ERR = re.compile(
    r"insufficient_quota|no credits|credit balance|quota exceeded|exceeded your current quota|billing|"
    r"invalid[_ ]api[_ ]key|incorrect api key|authentication|unauthorized|\b401\b|\b403\b|permission denied",
    re.I,
)


def is_account_error(message: str) -> bool:
    return bool(_ACCOUNT_ERR.search(message))


def block_provider(provider: str, reason: str = "") -> None:
    if provider == "ollama":
        return  # local, never an account problem
    _blocked[provider] = time.time() + _BLOCK_SECONDS
    logger.warning("Provider %s disabled for %ss: %s", provider, _BLOCK_SECONDS, reason[:120])


def provider_blocked(provider: str) -> bool:
    until = _blocked.get(provider)
    if until and until > time.time():
        return True
    _blocked.pop(provider, None)
    return False


async def run_role(selection: Selection, role: str, messages: list[BaseMessage], *,
                   project_id: str | None = None, max_tokens: int = 8000,
                   max_input_tokens: int = 60000, temperature: float | None = None,
                   on_progress: ProgressFn | None = None, rotate: int = 0) -> LLMResult:
    """Run a role on its model chain. `rotate` skips the first N models (used to get a second opinion)."""
    full = selection.chain(role) or selection.chain("coder") or selection.chain("chat")
    if not full:
        raise AllModelsFailed(f"No model available for role '{role}'.")
    chain = [c for c in full if not provider_blocked(c.provider)] or full
    if rotate:
        k = rotate % len(chain)
        chain = chain[k:] + chain[:k]  # start further down the chain, still fall back to the rest

    errors: list[str] = []
    for i, c in enumerate(chain):
        # Local models share one window between prompt and answer, so leave half for the answer.
        share = 0.45 if c.provider == "ollama" else 0.7
        budget = min(max_input_tokens, int((c.profile.get("context_k") or 32) * 1000 * share))
        msgs = trim_to_budget(messages, budget)
        start = time.perf_counter()
        try:
            try:
                text, tin, tout = await _stream_once(c, msgs, max_tokens, temperature, on_progress)
            except Exception as e:  # some models reject temperature or our output budget: retry once adjusted
                cap = re.search(r"max_tokens`?\s*must be less than or equal to\s*`?(\d+)", str(e))
                if cap:
                    text, tin, tout = await _stream_once(c, msgs, min(max_tokens, int(cap.group(1))), temperature,
                                                         on_progress)
                elif "temperature" in str(e).lower():
                    text, tin, tout = await _stream_once(c, msgs, max_tokens, temperature, on_progress,
                                                         omit_temperature=True)
                else:
                    raise
            if not text.strip():
                raise RuntimeError("Model returned an empty response")
            res = LLMResult(text, c.provider, c.model, time.perf_counter() - start, tin, tout, i > 0)
            await db.record_call({"project_id": project_id, "role": role, "success": True, **res.metrics()})
            return res
        except Exception as e:  # noqa: BLE001
            msg = str(e)[:300]
            if is_account_error(msg):
                block_provider(c.provider, msg)
            errors.append(f"{c.provider}/{c.model}: {msg}")
            logger.warning("[%s] %s/%s failed: %s", role, c.provider, c.model, msg)
            await db.record_call({
                "project_id": project_id, "role": role, "provider": c.provider, "model": c.model,
                "success": False, "latency": time.perf_counter() - start, "fallback_used": i > 0,
                "error": msg,
            })
    raise AllModelsFailed("All models failed for " + role + ":\n" + "\n".join(errors))
