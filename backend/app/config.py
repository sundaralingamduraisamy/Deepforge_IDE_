"""
Application configuration.

Values come from environment variables or `backend/.env`. API keys added from the
UI are stored separately in `<DATA_DIR>/secrets.json` (see app/store/secrets.py),
never in source files.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # ── Server ────────────────────────────────────────────────────────────────
    host: str = "127.0.0.1"  # localhost only by default; set 0.0.0.0 to expose
    port: int = 8000
    debug: bool = False
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    # Optional shared secret. When set, every API/WebSocket call must send it
    # as `Authorization: Bearer <token>` (REST) or `?token=` (WebSocket).
    access_token: str = ""

    # ── Storage ───────────────────────────────────────────────────────────────
    data_dir: Path = BACKEND_DIR / ".data"

    # ── Provider API keys (optional; can also be added from the UI) ──────────
    groq_api_key: str = ""
    openai_api_key: str = ""
    anthropic_api_key: str = ""
    google_api_key: str = ""
    openrouter_api_key: str = ""
    ollama_base_url: str = "http://localhost:11434"
    # Context window requested from Ollama. Its own default (often 4096) is too small for fix prompts.
    ollama_num_ctx: int = 16384

    # ── Pipeline ──────────────────────────────────────────────────────────────
    temperature: float = 0.2
    max_fix_attempts: int = 3
    build_timeout_seconds: int = 180
    npm_install_timeout_seconds: int = 600
    llm_timeout_seconds: int = 180
    scout_cache_seconds: int = 600
    # Skip real `npm`/`tsc`/`vite` builds (used by tests or machines without Node).
    skip_build: bool = Field(default=False)

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def workspaces_dir(self) -> Path:
        # Workspaces live *inside* the template folder so Node's module resolution
        # walks up and finds the shared, pre-installed node_modules.
        return self.template_dir / "workspaces"

    @property
    def template_dir(self) -> Path:
        return self.data_dir / "react-template"

    @property
    def db_path(self) -> Path:
        return self.data_dir / "deepforge.sqlite3"


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    s.data_dir.mkdir(parents=True, exist_ok=True)
    return s
