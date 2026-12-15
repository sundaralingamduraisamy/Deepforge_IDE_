"""
Local API-key store.

Keys typed into the Settings page are saved in `<DATA_DIR>/secrets.json`
(git-ignored). Environment variables are used as a fallback. Keys are never
sent back to the browser — only a masked preview.
"""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path

from app.config import get_settings

PROVIDERS = ("groq", "openai", "anthropic", "google", "openrouter", "ollama")

_lock = threading.Lock()


def _path() -> Path:
    return get_settings().data_dir / "secrets.json"


def _read() -> dict[str, str]:
    p = _path()
    if not p.exists():
        return {}
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
        return {k: v for k, v in data.items() if isinstance(v, str)}
    except (OSError, json.JSONDecodeError):
        return {}


def _env_value(provider: str) -> str:
    s = get_settings()
    return {
        "groq": s.groq_api_key,
        "openai": s.openai_api_key,
        "anthropic": s.anthropic_api_key,
        "google": s.google_api_key,
        "openrouter": s.openrouter_api_key,
        "ollama": s.ollama_base_url,
    }.get(provider, "")


def get_key(provider: str) -> str:
    """Return the key (or base URL for Ollama) for a provider, UI value first."""
    with _lock:
        stored = _read().get(provider, "")
    return stored or _env_value(provider)


def set_key(provider: str, value: str) -> None:
    if provider not in PROVIDERS:
        raise ValueError(f"Unknown provider: {provider}")
    with _lock:
        data = _read()
        if value:
            data[provider] = value.strip()
        else:
            data.pop(provider, None)
        p = _path()
        tmp = p.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
        os.replace(tmp, p)


def mask(value: str) -> str:
    if not value:
        return ""
    if value.startswith("http"):
        return value
    return f"{value[:4]}…{value[-4:]}" if len(value) > 10 else "••••"


def source(provider: str) -> str:
    with _lock:
        if _read().get(provider):
            return "ui"
    value = _env_value(provider)
    if provider == "ollama" and value.rstrip("/") == "http://localhost:11434":
        return "default"
    return "env" if value else "none"
