"""
Model Scout — picks the best available model for every pipeline role
*before* any project work starts.

Steps
1. Discover: ask every configured provider which models the key can use now.
2. Profile: attach a capability profile (coding / reasoning / speed / context / cost).
3. Score:   weight the profile per role (classifier, architect, coder, fixer, chat),
            adjusted for the user's strategy (quality / balanced / speed / free)
            and the estimated complexity of the request.
4. Verify:  send a tiny "ping" to the top candidates to confirm the key really works
            and measure real latency; dead models are dropped, latency feeds back
            into the speed score.
5. Decide:  return a primary model plus ranked fallbacks for each role, with a
            human-readable reason.
"""

from __future__ import annotations

import asyncio
import logging
import re
import time
from dataclasses import asdict, dataclass, field

from langchain_core.messages import HumanMessage

from app.config import get_settings
from app.llm.catalog import Profile, profile_for
from app.llm.providers import PROVIDER_LABELS, DiscoveredModel, ProviderStatus, build_chat_model, discover
from app.store.secrets import PROVIDERS

logger = logging.getLogger(__name__)

ROLES = ("classifier", "architect", "coder", "fixer", "chat")

ROLE_LABELS = {
    "classifier": "Intent Classifier",
    "architect": "Architect",
    "coder": "Code Generator",
    "fixer": "Build Fixer",
    "chat": "Assistant",
}

# weights: coding, reasoning, speed, context, cost-saving
BASE_WEIGHTS: dict[str, dict[str, float]] = {
    "classifier": {"coding": 0.05, "reasoning": 0.35, "speed": 0.45, "context": 0.0, "cost": 0.15},
    "architect": {"coding": 0.30, "reasoning": 0.50, "speed": 0.10, "context": 0.0, "cost": 0.10},
    "coder": {"coding": 0.60, "reasoning": 0.20, "speed": 0.08, "context": 0.07, "cost": 0.05},
    "fixer": {"coding": 0.50, "reasoning": 0.30, "speed": 0.12, "context": 0.03, "cost": 0.05},
    "chat": {"coding": 0.30, "reasoning": 0.40, "speed": 0.25, "context": 0.0, "cost": 0.05},
}

STRATEGIES = ("balanced", "quality", "speed", "free")


@dataclass
class Candidate:
    provider: str
    model: str
    profile: dict
    free: bool
    score: float = 0.0
    latency: float | None = None
    verified: bool | None = None

    @property
    def key(self) -> str:
        return f"{self.provider}:{self.model}"


@dataclass
class RoleChoice:
    role: str
    label: str
    primary: Candidate | None
    fallbacks: list[Candidate] = field(default_factory=list)
    reason: str = ""


@dataclass
class Selection:
    strategy: str
    complexity: str
    roles: dict[str, RoleChoice]
    providers: list[dict]
    candidates_considered: int
    created_at: float

    def to_dict(self) -> dict:
        return asdict(self)

    def chain(self, role: str) -> list[Candidate]:
        rc = self.roles.get(role)
        if not rc or not rc.primary:
            return []
        return [rc.primary, *rc.fallbacks]


class NoModelsAvailable(RuntimeError):
    pass


# ── Complexity estimate (cheap, no LLM call) ─────────────────────────────────

_COMPLEX_HINTS = re.compile(
    r"\b(auth|login|database|dashboard|e-?commerce|admin|multi|real-?time|chat|payment|"
    r"analytics|crud|api|backend|full-?stack|role|kanban|calendar|charts?|3d|game|editor)\b",
    re.IGNORECASE,
)


def estimate_complexity(prompt: str) -> str:
    hits = len(set(m.lower() for m in _COMPLEX_HINTS.findall(prompt)))
    words = len(prompt.split())
    if hits >= 3 or words > 80:
        return "complex"
    if hits >= 1 or words > 25:
        return "medium"
    return "simple"


# ── Scoring ──────────────────────────────────────────────────────────────────

def _weights(role: str, strategy: str, complexity: str) -> dict[str, float]:
    w = dict(BASE_WEIGHTS[role])
    if strategy == "quality":
        w["cost"] = 0.0
        w["speed"] *= 0.5
    elif strategy == "speed":
        w["speed"] += 0.3
    elif strategy == "free":
        w["cost"] += 0.1
    if complexity == "complex" and role in ("architect", "coder", "fixer"):
        w["coding"] += 0.1
        w["reasoning"] += 0.1
        w["speed"] *= 0.6
    elif complexity == "simple" and role in ("coder", "architect"):
        w["speed"] += 0.1
    total = sum(w.values()) or 1.0
    return {k: v / total for k, v in w.items()}


def _score(c: Candidate, w: dict[str, float]) -> float:
    p = c.profile
    speed = p["speed"]
    if c.latency is not None:  # measured latency beats the catalog guess
        speed = max(1.0, min(10.0, 10.5 - c.latency * 2.5))
    context = min(10.0, (p["context_k"] or 8) / 20)
    cost_saving = 10 - p["cost"] * 3.3 if not c.free else 10
    raw = (
        w["coding"] * p["coding"]
        + w["reasoning"] * p["reasoning"]
        + w["speed"] * speed
        + w["context"] * context
        + w["cost"] * cost_saving
    )
    return round(raw * 10, 1)  # 0–100


def _reason(role: str, c: Candidate, strategy: str, complexity: str) -> str:
    p = c.profile
    strengths = sorted(
        [("coding", p["coding"]), ("reasoning", p["reasoning"]), ("speed", p["speed"])],
        key=lambda x: -x[1],
    )
    best = ", ".join(f"{k} {v}/10" for k, v in strengths[:2])
    extras = []
    if c.free or p["cost"] == 0:
        extras.append("free/low-cost")
    if p.get("open_source"):
        extras.append("open-source")
    if c.latency is not None:
        extras.append(f"answered a live ping in {c.latency:.2f}s")
    extra = f"; {', '.join(extras)}" if extras else ""
    return (f"{p['family']} via {PROVIDER_LABELS[c.provider]} scored {c.score}/100 for "
            f"{ROLE_LABELS[role].lower()} on a {complexity} request ({strategy} strategy): {best}{extra}.")


# ── Discovery & verification (cached) ────────────────────────────────────────

_discovery_cache: tuple[float, list[ProviderStatus]] | None = None
_ping_cache: dict[str, tuple[float, bool, float | None]] = {}
_lock = asyncio.Lock()


async def discover_all(force: bool = False) -> list[ProviderStatus]:
    global _discovery_cache
    ttl = get_settings().scout_cache_seconds
    async with _lock:
        if not force and _discovery_cache and time.time() - _discovery_cache[0] < ttl:
            return _discovery_cache[1]
        statuses = await asyncio.gather(*(discover(p) for p in PROVIDERS))
        _discovery_cache = (time.time(), list(statuses))
        return list(statuses)


def invalidate_cache() -> None:
    global _discovery_cache
    _discovery_cache = None
    _ping_cache.clear()


async def ping(c: Candidate, timeout: float = 25) -> tuple[bool, float | None]:
    ttl = get_settings().scout_cache_seconds
    from app.llm.invoke import provider_blocked
    if provider_blocked(c.provider):
        return False, None
    cached = _ping_cache.get(c.key)
    if cached and time.time() - cached[0] < ttl:
        return cached[1], cached[2]
    try:
        llm = build_chat_model(c.provider, c.model, max_tokens=16, temperature=0)
        start = time.perf_counter()
        await asyncio.wait_for(llm.ainvoke([HumanMessage(content="Reply with the single word OK.")]), timeout)
        latency = time.perf_counter() - start
        result = (True, latency)
    except Exception as e:  # noqa: BLE001
        logger.info("Ping failed for %s: %s", c.key, str(e)[:160])
        from app.llm.invoke import block_provider, is_account_error
        if is_account_error(str(e)):
            block_provider(c.provider, str(e))
        result = (False, None)
    _ping_cache[c.key] = (time.time(), *result)
    return result


def _candidates(statuses: list[ProviderStatus], strategy: str) -> list[Candidate]:
    out: list[Candidate] = []
    seen: set[str] = set()
    for st in statuses:
        if not st.reachable:
            continue
        from app.llm.invoke import provider_blocked
        if provider_blocked(st.provider):
            continue  # out of credit or key rejected during an earlier call
        for m in st.models:
            prof = profile_for(m.model, m.provider)
            # OpenRouter lists everything; keep only recognised open-source models there.
            if m.provider == "openrouter" and not prof.open_source:
                continue
            c = Candidate(m.provider, m.model, _with_ctx(prof, m), m.free or prof.cost == 0)
            if c.key in seen:
                continue
            seen.add(c.key)
            if strategy == "free" and not c.free:
                continue
            out.append(c)
    return out


def _with_ctx(prof: Profile, m: DiscoveredModel) -> dict:
    d = prof.as_dict()
    if m.context_k:
        d["context_k"] = m.context_k
    return d


async def select_models(prompt: str, strategy: str = "balanced", *, verify: bool = True,
                        force_refresh: bool = False) -> Selection:
    strategy = strategy if strategy in STRATEGIES else "balanced"
    complexity = estimate_complexity(prompt)
    statuses = await discover_all(force=force_refresh)
    cands = _candidates(statuses, strategy)
    if not cands:
        raise NoModelsAvailable(
            "No usable models found. Add at least one API key in Settings "
            "(a free Groq key is enough) or start Ollama locally."
        )

    # Rank per role with catalog scores first.
    ranked: dict[str, list[Candidate]] = {}
    for role in ROLES:
        w = _weights(role, strategy, complexity)
        scored = []
        for c in cands:
            cc = Candidate(c.provider, c.model, c.profile, c.free)
            cc.score = _score(cc, w)
            scored.append(cc)
        scored.sort(key=lambda x: -x.score)
        ranked[role] = scored

    # Verify the top few per role with a live ping (shared across roles).
    if verify:
        top_keys: dict[str, Candidate] = {}
        for role in ROLES:
            for c in ranked[role][:3]:
                top_keys.setdefault(c.key, c)
        results = await asyncio.gather(*(ping(c) for c in top_keys.values()))
        alive = {k: r for k, r in zip(top_keys.keys(), results)}
        for role in ROLES:
            w = _weights(role, strategy, complexity)
            keep = []
            for c in ranked[role]:
                if c.key in alive:
                    ok, lat = alive[c.key]
                    if not ok:
                        continue
                    c.verified, c.latency = True, lat
                    c.score = _score(c, w)
                keep.append(c)
            keep.sort(key=lambda x: (-(x.verified or False), -x.score))
            ranked[role] = keep

    roles: dict[str, RoleChoice] = {}
    for role in ROLES:
        lst = ranked[role]
        if not lst:
            roles[role] = RoleChoice(role, ROLE_LABELS[role], None, [], "No working model found.")
            continue
        primary = lst[0]
        # Fallbacks: prefer a different provider first so one outage can't stop the run.
        fallbacks = [c for c in lst[1:] if c.provider != primary.provider][:1]
        fallbacks += [c for c in lst[1:] if c not in fallbacks][: 3 - len(fallbacks)]
        roles[role] = RoleChoice(role, ROLE_LABELS[role], primary, fallbacks,
                                 _reason(role, primary, strategy, complexity))

    if all(rc.primary is None for rc in roles.values()):
        raise NoModelsAvailable("Every candidate model failed a live check. Verify your API keys in Settings.")

    providers = [
        {"provider": s.provider, "label": s.label, "configured": s.configured, "reachable": s.reachable,
         "error": s.error, "model_count": len(s.models)}
        for s in statuses
    ]
    return Selection(strategy, complexity, roles, providers, len(cands), time.time())


async def catalog_view(force: bool = False) -> dict:
    """All discovered models with their profiles, for the Models page."""
    statuses = await discover_all(force=force)
    models = []
    for c in _candidates(statuses, "balanced"):
        scores = {role: _score(c, _weights(role, "balanced", "medium")) for role in ROLES}
        ping_info = _ping_cache.get(c.key)
        models.append({
            "provider": c.provider, "model": c.model, "free": c.free, "profile": c.profile,
            "scores": scores,
            "verified": None if not ping_info else ping_info[1],
            "latency": None if not ping_info else ping_info[2],
        })
    models.sort(key=lambda m: -m["scores"]["coder"])
    providers = [
        {"provider": s.provider, "label": s.label, "configured": s.configured, "reachable": s.reachable,
         "error": s.error, "model_count": len(s.models)}
        for s in statuses
    ]
    return {"providers": providers, "models": models}
