"""
Model capability catalog.

Model IDs change every few months, so instead of a fixed list we match model IDs
against *families* (regular expressions) and attach a capability profile to each.
Any model a provider reports that matches no family gets a neutral default, so new
models still work — they just aren't preferred until a profile is added here.

Scores are 1–10. `cost` is a tier: 0 = free / near-free, 1 = cheap, 2 = mid, 3 = premium.
"""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class Profile:
    family: str
    coding: int
    reasoning: int
    speed: int
    context_k: int
    cost: int
    open_source: bool = False

    def as_dict(self) -> dict:
        return asdict(self)


# Order matters: the first matching pattern wins, so specific patterns go first.
FAMILIES: list[tuple[str, Profile]] = [
    # ── Anthropic ──
    (r"claude-opus-5", Profile("Claude Opus 5", 10, 10, 4, 200, 3)),
    (r"claude-sonnet-5", Profile("Claude Sonnet 5", 10, 9, 6, 200, 2)),
    (r"claude-fable-5", Profile("Claude Fable 5", 9, 9, 6, 200, 2)),
    (r"claude-haiku-5", Profile("Claude Haiku 5", 8, 7, 9, 200, 1)),
    (r"claude-opus-4", Profile("Claude Opus 4", 9, 9, 4, 200, 3)),
    (r"claude-sonnet-4", Profile("Claude Sonnet 4", 9, 8, 6, 200, 2)),
    (r"claude-haiku-4|claude-.*haiku", Profile("Claude Haiku", 7, 6, 9, 200, 1)),
    (r"claude-3", Profile("Claude 3.x", 6, 6, 7, 200, 2)),
    # ── OpenAI (open-weight first, they also appear on Groq/OpenRouter) ──
    (r"gpt-oss-120b", Profile("GPT-OSS 120B", 8, 8, 9, 128, 0, True)),
    (r"gpt-oss-20b", Profile("GPT-OSS 20B", 6, 6, 10, 128, 0, True)),
    (r"gpt-5.*(nano)", Profile("GPT-5 nano", 6, 6, 9, 400, 0)),
    (r"gpt-5.*(mini)", Profile("GPT-5 mini", 8, 7, 8, 400, 1)),
    (r"gpt-5.*codex", Profile("GPT-5 Codex", 10, 9, 5, 400, 2)),
    (r"gpt-5", Profile("GPT-5", 9, 9, 5, 400, 2)),
    (r"gpt-4\.1-nano", Profile("GPT-4.1 nano", 5, 5, 10, 1000, 0)),
    (r"gpt-4\.1-mini", Profile("GPT-4.1 mini", 7, 6, 8, 1000, 1)),
    (r"gpt-4\.1", Profile("GPT-4.1", 8, 7, 7, 1000, 2)),
    (r"gpt-4o-mini", Profile("GPT-4o mini", 6, 5, 9, 128, 0)),
    (r"gpt-4o", Profile("GPT-4o", 7, 7, 7, 128, 2)),
    (r"^o\d(-mini)?", Profile("OpenAI o-series", 8, 10, 3, 200, 2)),
    # ── Google ──
    (r"gemini-[3-9].*pro", Profile("Gemini Pro (3.x+)", 9, 9, 5, 1000, 2)),
    (r"gemini-[3-9].*flash-lite", Profile("Gemini Flash-Lite (3.x+)", 6, 6, 10, 1000, 0)),
    (r"gemini-[3-9].*flash", Profile("Gemini Flash (3.x+)", 8, 8, 9, 1000, 1)),
    (r"gemini-2\.5-pro", Profile("Gemini 2.5 Pro", 8, 8, 5, 1000, 2)),
    (r"gemini-2\.5-flash-lite", Profile("Gemini 2.5 Flash-Lite", 5, 5, 10, 1000, 0)),
    (r"gemini-2\.5-flash", Profile("Gemini 2.5 Flash", 7, 7, 9, 1000, 1)),
    (r"gemini-2\.0", Profile("Gemini 2.0", 6, 6, 9, 1000, 0)),
    # ── Open-source families (Groq, OpenRouter, Ollama) ──
    (r"qwen.*coder", Profile("Qwen Coder", 9, 7, 7, 256, 0, True)),
    (r"qwen3", Profile("Qwen 3.x", 8, 8, 8, 128, 0, True)),
    (r"qwen", Profile("Qwen", 6, 6, 7, 32, 0, True)),
    (r"kimi-k2", Profile("Kimi K2", 9, 8, 6, 256, 1, True)),
    (r"deepseek.*(r1|reason)", Profile("DeepSeek R1", 8, 9, 3, 128, 0, True)),
    (r"deepseek.*coder", Profile("DeepSeek Coder", 8, 7, 6, 128, 0, True)),
    (r"deepseek", Profile("DeepSeek V3.x", 9, 8, 5, 128, 0, True)),
    (r"glm-?4", Profile("GLM 4.x", 8, 8, 6, 128, 0, True)),
    (r"devstral|codestral", Profile("Mistral Code", 8, 6, 7, 256, 0, True)),
    (r"mistral|mixtral", Profile("Mistral", 6, 6, 8, 32, 0, True)),
    (r"llama-?4", Profile("Llama 4", 7, 6, 8, 128, 0, True)),
    (r"llama-?3\.3|llama3\.3", Profile("Llama 3.3 70B", 6, 6, 8, 128, 0, True)),
    (r"llama-?3\.\d.*(8b|instant)|llama3:8b|llama3\.1:8b", Profile("Llama 3 8B", 4, 4, 10, 128, 0, True)),
    (r"llama", Profile("Llama", 5, 5, 7, 8, 0, True)),
    (r"gemma", Profile("Gemma", 5, 5, 8, 128, 0, True)),
    (r"phi-?\d", Profile("Phi", 5, 5, 9, 16, 0, True)),
]

DEFAULT_PROFILE = Profile("Unknown model", 5, 5, 6, 32, 1)

# Models that are not general chat/code models.
EXCLUDE = re.compile(
    r"whisper|tts|embed|guard|moderation|dall-e|image|imagen|veo|audio|realtime|"
    r"transcribe|search|computer-use|orpheus|playai|aqa|lyria|vision-only|"
    r"babbage|davinci|gpt-3\.5|compound|safeguard|-native-audio|-live|tts",
    re.IGNORECASE,
)

_compiled = [(re.compile(p, re.IGNORECASE), prof) for p, prof in FAMILIES]


def _ollama_ctx_k() -> int:
    from app.config import get_settings
    return max(4, get_settings().ollama_num_ctx // 1000)


def profile_for(model_id: str, provider: str) -> Profile:
    for rx, prof in _compiled:
        if rx.search(model_id):
            if provider == "ollama":
                # Runs on the user's own machine: free, but usually slower.
                return Profile(prof.family + " (local)", prof.coding, prof.reasoning,
                               max(2, prof.speed - 4), min(prof.context_k, _ollama_ctx_k()), 0, True)
            return prof
    if provider == "ollama":
        return Profile("Local model", 4, 4, 4, _ollama_ctx_k(), 0, True)
    return DEFAULT_PROFILE


def is_chat_model(model_id: str) -> bool:
    return not EXCLUDE.search(model_id)
