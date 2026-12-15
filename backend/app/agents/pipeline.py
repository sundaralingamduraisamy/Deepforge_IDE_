"""
The DeepForge multi-agent pipeline (LangGraph).

    scout ─► classify ─┬─► plan ─► generate ─┐
                       ├─► edit ─────────────┼─► build ─┬─► finalize ─► END
                       │                     │          └─► fix ─► build (loop, max N)
                       └─► chat ─► END

Every node reports progress through an `emit` callback, which the WebSocket
layer forwards to the browser in real time.
"""

from __future__ import annotations

import json
import logging
import posixpath
import re
from typing import Any, Awaitable, Callable, TypedDict

from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, SystemMessage
from langchain_core.runnables import RunnableConfig
from langgraph.graph import END, START, StateGraph

from app.agents import prompts
from app.build import files as F
from app.build import repair
from app.build.runner import build_project
from app.build.template import DEFAULT_INDEX_CSS, PROTECTED_FILES, scaffold_files
from app.config import get_settings
from app.llm.invoke import AllModelsFailed, run_role
from app.llm.scout import Selection, select_models
from app.store import db

logger = logging.getLogger(__name__)

Emit = Callable[[dict], Awaitable[None]]


class State(TypedDict, total=False):
    project_id: str
    prompt: str
    strategy: str
    history: list[dict[str, str]]
    files: dict[str, str]
    has_project: bool
    selection: Selection
    intent: str
    name: str
    title: str
    plan: dict[str, Any]
    build_ok: bool | None
    build_errors: str
    errors_seen: list[str]
    fix_attempts: int
    reply: str
    preview_url: str


def _emit(config: RunnableConfig) -> Emit:
    return config["configurable"]["emit"]


async def _stage(config: RunnableConfig, stage: str, status: str, message: str, **extra) -> None:
    await _emit(config)({"type": "stage", "stage": stage, "status": status, "message": message, **extra})


def _progress(config: RunnableConfig, role: str):
    emit = _emit(config)

    async def cb(chars: int, tail: str = "") -> None:
        await emit({"type": "progress", "role": role, "chars": chars, "tail": tail})

    return cb


async def _llm_event(config: RunnableConfig, role: str, res) -> None:
    await _emit(config)({"type": "llm", "role": role, **res.metrics()})


def _history_messages(history: list[dict[str, str]], limit: int = 8) -> list[BaseMessage]:
    out: list[BaseMessage] = []
    for m in history[-limit:]:
        content = m.get("content", "")[:4000]
        out.append(HumanMessage(content=content) if m.get("role") == "user" else AIMessage(content=content))
    return out


def _files_block(files: dict[str, str], only: set[str] | None = None, skip_protected: bool = True) -> str:
    parts = []
    for path in sorted(files):
        if only is not None and path not in only:
            continue
        if skip_protected and path in PROTECTED_FILES:
            continue
        parts.append(f'<file path="{path}">\n{files[path]}</file>')
    return "\n\n".join(parts)


def _slug(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s[:40] or "deepforge-app"


def _merge_generated(existing: dict[str, str], new: dict[str, str], name: str, title: str,
                     has_frontend: bool) -> tuple[dict[str, str], list[str]]:
    merged = dict(existing)
    changed = []
    for path, content in new.items():
        if path in PROTECTED_FILES:
            continue  # platform-owned files keep builds predictable
        if merged.get(path) != content:
            changed.append(path)
        merged[path] = content
    if has_frontend:
        for path, content in scaffold_files(name, title).items():
            if merged.get(path) != content:
                merged[path] = content
                changed.append(path)
        if "src/index.css" not in merged:
            merged["src/index.css"] = DEFAULT_INDEX_CSS
            changed.append("src/index.css")
        elif '@import "tailwindcss"' not in merged["src/index.css"] and "@import 'tailwindcss'" not in merged["src/index.css"]:
            merged["src/index.css"] = '@import "tailwindcss";\n\n' + merged["src/index.css"]
    return merged, changed


# ── Nodes ────────────────────────────────────────────────────────────────────

async def scout_node(state: State, config: RunnableConfig) -> dict:
    await _stage(config, "scout", "running", "Model Scout is checking your providers and benchmarking models…")
    selection = await select_models(state["prompt"], state.get("strategy", "balanced"))
    await _emit(config)({"type": "selection", "selection": selection.to_dict()})
    primary = selection.roles["coder"].primary
    await _stage(config, "scout", "done",
                 f"Selected {primary.model} ({primary.provider}) as lead coder from "
                 f"{selection.candidates_considered} candidate models.")
    return {"selection": selection}


async def classify_node(state: State, config: RunnableConfig) -> dict:
    await _stage(config, "classify", "running", "Understanding your request…")
    has_project = bool(state.get("has_project"))
    msgs = [
        SystemMessage(content=prompts.CLASSIFIER_PROMPT),
        HumanMessage(content=json.dumps({"has_project": has_project, "message": state["prompt"]})),
    ]
    res = await run_role(state["selection"], "classifier", msgs, project_id=state["project_id"],
                         max_tokens=400, temperature=0)
    await _llm_event(config, "classifier", res)
    data = F.extract_json_object(res.text)
    intent = data.get("intent", "frontend")
    if intent not in ("frontend", "backend", "fullstack", "edit", "chat"):
        intent = "frontend"
    if intent == "edit" and not has_project:
        intent = "frontend"
    name = state.get("name") or _slug(data.get("project_name") or state["prompt"])
    title = state.get("title") or (data.get("title") or name.replace("-", " ").title())[:80]
    await _stage(config, "classify", "done", f"Intent: {intent}. {data.get('summary', '')}".strip(),
                 intent=intent)
    return {"intent": intent, "name": name, "title": title}


def route_intent(state: State) -> str:
    return {"edit": "edit", "chat": "chat"}.get(state["intent"], "plan")


async def plan_node(state: State, config: RunnableConfig) -> dict:
    await _stage(config, "plan", "running", "Architect is designing the project…")
    msgs = [
        SystemMessage(content=prompts.ARCHITECT_PROMPT),
        HumanMessage(content=f"Intent: {state['intent']}\nRequest: {state['prompt']}"),
    ]
    res = await run_role(state["selection"], "architect", msgs, project_id=state["project_id"],
                         max_tokens=2500, temperature=0.3, on_progress=_progress(config, "architect"))
    await _llm_event(config, "architect", res)
    plan = F.extract_json_object(res.text) or {"title": state["title"], "files": [], "features": []}
    if plan.get("title"):
        state_title = str(plan["title"])[:80]
    else:
        state_title = state["title"]
    await _emit(config)({"type": "plan", "plan": plan})
    await _stage(config, "plan", "done", f"Planned {len(plan.get('files', []))} files and "
                 f"{len(plan.get('features', []))} features.")
    return {"plan": plan, "title": state_title}


async def generate_node(state: State, config: RunnableConfig) -> dict:
    await _stage(config, "generate", "running", "Writing the code…")
    intent = state["intent"]
    msgs = [
        SystemMessage(content=prompts.CODER_PROMPT),
        HumanMessage(content=(
            f"Request: {state['prompt']}\nIntent: {intent}\n\nPlan:\n{json.dumps(state.get('plan', {}), indent=2)}"
            + ("\n\nThis is backend-only: still build a polished React frontend that documents and "
               "demonstrates the API (endpoint explorer with sample responses)." if intent == "backend" else "")
        )),
    ]
    res = await run_role(state["selection"], "coder", msgs, project_id=state["project_id"],
                         max_tokens=24000, temperature=0.2, on_progress=_progress(config, "coder"))
    await _llm_event(config, "coder", res)
    new_files = F.parse_files(res.text)
    if not new_files:
        raise RuntimeError("The model did not return any files. Try again or choose the Quality strategy.")
    files, changed = _merge_generated({}, new_files, state["name"], state["title"], has_frontend=True)
    await _emit(config)({"type": "files", "files": files, "changed": changed})
    await _stage(config, "generate", "done", f"Generated {len(new_files)} files.")
    return {"files": files, "fix_attempts": 0}


async def edit_node(state: State, config: RunnableConfig) -> dict:
    await _stage(config, "generate", "running", "Applying your change…")
    msgs = [
        SystemMessage(content=prompts.EDITOR_PROMPT),
        *_history_messages(state.get("history", []), 6),
        HumanMessage(content=f"Current project files:\n\n{_files_block(state['files'])}\n\n"
                             f"Change request: {state['prompt']}"),
    ]
    res = await run_role(state["selection"], "coder", msgs, project_id=state["project_id"],
                         max_tokens=24000, temperature=0.2, on_progress=_progress(config, "coder"))
    await _llm_event(config, "coder", res)
    updates = F.parse_files(res.text)
    files = dict(state["files"])
    for d in F.parse_deletes(res.text):
        if d not in PROTECTED_FILES:
            files.pop(d, None)
    files, changed = _merge_generated(files, updates, state["name"], state["title"], has_frontend=True)
    await _emit(config)({"type": "files", "files": files, "changed": changed})
    await _stage(config, "generate", "done", f"Updated {len(changed)} file(s).")
    return {"files": files, "fix_attempts": 0}


async def _build_once(state: State, config: RunnableConfig, files: dict[str, str], attempt: int):
    report = await build_project(state["project_id"], files)
    await db.record_build(state["project_id"], attempt, report.ok, report.duration, report.errors)
    checks = [
        {"stage": c.stage, "ok": c.ok, "skipped": c.skipped, "duration": round(c.duration, 2),
         "errors": c.errors, "log": c.log}
        for c in report.checks
    ]
    await _emit(config)({"type": "build", "attempt": attempt, "ok": report.ok, "checks": checks,
                         "duration": round(report.duration, 2)})
    return report


async def build_node(state: State, config: RunnableConfig) -> dict:
    attempt = state.get("fix_attempts", 0)
    label = "Building and type-checking…" if attempt == 0 else f"Rebuilding after fix #{attempt}…"
    await _stage(config, "build", "running", label, attempt=attempt)

    # Deterministic repairs first: wrong relative paths, Tailwind v3 leftovers.
    files, notes = repair.pre_build(state["files"])
    report = await _build_once(state, config, files, attempt)

    # Then repairs driven by the real compiler output, without spending an LLM fix attempt.
    for _ in range(3):
        if report.ok:
            break
        files2, more = repair.from_errors(files, report.errors)
        if files2 == files and any(c.stage == "vite build" and not c.ok for c in report.checks):
            files2, more = repair.reset_css(files, report.errors, DEFAULT_INDEX_CSS)
        if files2 == files:
            break
        files, notes = files2, notes + more
        await _stage(config, "build", "running", "Applied automatic repairs, rebuilding…", attempt=attempt)
        report = await _build_once(state, config, files, attempt)

    if notes:
        changed = sorted(p for p in files if files[p] != state["files"].get(p))
        await _emit(config)({"type": "files", "files": files, "changed": changed})
        await _emit(config)({"type": "repair", "notes": notes})

    preview_url = f"/preview/{state['project_id']}/" if report.preview_ready else ""
    if report.ok:
        skipped = any(c.skipped for c in report.checks)
        msg = (f"Build passed in {report.duration:.1f}s" + (" (first try)." if attempt == 0 else f" after {attempt} fix(es).")
               if not skipped else "Static checks passed (full build skipped: Node.js not available).")
        await _stage(config, "build", "done", msg, attempt=attempt)
    else:
        await _stage(config, "build", "error", f"Build failed: {len(report.errors.splitlines())} error line(s).",
                     attempt=attempt)
    errors_seen = [*state.get("errors_seen", []), report.errors] if not report.ok else state.get("errors_seen", [])
    return {"files": files, "build_ok": report.ok, "build_errors": report.errors, "preview_url": preview_url,
            "errors_seen": errors_seen}


def route_build(state: State) -> str:
    if state.get("build_ok"):
        return "finalize"
    if state.get("fix_attempts", 0) < get_settings().max_fix_attempts:
        return "fix"
    return "finalize"


def _files_mentioned(errors: str, files: dict[str, str]) -> set[str]:
    hit = {p for p in files if p in errors}
    # Add the local files those files import, so the fixer sees the real exports and signatures.
    for p in list(hit):
        for spec in re.findall(r"""from\s+['"](\.{1,2}/[^'"]+)['"]""", files.get(p, "")):
            base = posixpath.normpath(posixpath.join(posixpath.dirname(p), spec))
            for ext in ("", ".ts", ".tsx", "/index.ts", "/index.tsx"):
                if base + ext in files:
                    hit.add(base + ext)
    # Always include the root component and css so the fixer has context.
    return hit | {p for p in ("src/App.tsx", "src/index.css", "src/types.ts") if p in files}


async def fix_node(state: State, config: RunnableConfig) -> dict:
    attempt = state.get("fix_attempts", 0) + 1
    await _stage(config, "fix", "running", f"Build Fixer is repairing errors (attempt {attempt})…", attempt=attempt)
    files = state["files"]
    errors = state.get("build_errors", "")
    seen = state.get("errors_seen", [])
    # The same errors as the round before mean the last fix did nothing: change model and approach.
    stuck = len(seen) >= 2 and seen[-1].strip() == seen[-2].strip()
    relevant = _files_mentioned(errors, files)
    listing = "\n".join(f"- {p}" for p in sorted(files))
    note = ("\n\nIMPORTANT: a previous fix attempt left these exact errors unchanged. Do not repeat it. "
            "If a component is hard to repair, rewrite that file completely in a simpler way.") if stuck else ""
    msgs = [
        SystemMessage(content=prompts.FIXER_PROMPT),
        HumanMessage(content=(
            f"All files in the project:\n{listing}\n\nBUILD ERRORS:\n{errors}{note}\n\n"
            f"Relevant files:\n\n{_files_block(files, only=relevant)}"
        )),
    ]
    changed: list[str] = []
    merged = files
    chain_len = max(1, len(state["selection"].chain("fixer")))
    # Try models until one actually changes a file. With a single model, retry it hotter instead.
    tries = 3
    for n in range(tries):
        rotate = ((1 if stuck else 0) + n) % chain_len
        hot = stuck or n > 0
        try:
            res = await run_role(state["selection"], "fixer", msgs, project_id=state["project_id"], max_tokens=16000,
                                 temperature=0.6 if hot else 0.1, rotate=rotate,
                                 on_progress=_progress(config, "fixer"))
        except AllModelsFailed as e:
            logger.warning("Fixer failed: %s", str(e)[:300])
            await _emit(config)({"type": "repair", "notes": [f"fixer model call failed: {str(e).splitlines()[-1][:200]}"]})
            continue
        await _llm_event(config, "fixer", res)
        updates = F.parse_files(res.text)
        merged, changed = _merge_generated(files, updates, state["name"], state["title"], has_frontend=True)
        if changed:
            break
    await _emit(config)({"type": "files", "files": merged, "changed": changed})
    await _stage(config, "fix", "done", f"Patched {len(changed)} file(s)." if changed else "No usable patch from the fixer.",
                 attempt=attempt)
    return {"files": merged, "fix_attempts": attempt}


async def chat_node(state: State, config: RunnableConfig) -> dict:
    await _stage(config, "chat", "running", "Thinking…")
    context = ""
    if state.get("files"):
        context = "\n\nThe user's current project files:\n" + "\n".join(sorted(state["files"]))
    msgs = [
        SystemMessage(content=prompts.CHAT_PROMPT + context),
        *_history_messages(state.get("history", [])),
        HumanMessage(content=state["prompt"]),
    ]
    res = await run_role(state["selection"], "chat", msgs, project_id=state["project_id"],
                         max_tokens=4000, on_progress=_progress(config, "chat"))
    await _llm_event(config, "chat", res)
    await _stage(config, "chat", "done", "Answered.")
    return {"reply": res.text}


async def finalize_node(state: State, config: RunnableConfig) -> dict:
    ok = state.get("build_ok")
    n = len(state.get("files", {}))
    if ok:
        reply = f"**{state['title']}** is ready: {n} files, build passing"
        reply += "." if not state.get("fix_attempts") else f" after {state['fix_attempts']} automatic fix(es)."
    else:
        reply = (f"**{state['title']}** was generated ({n} files) but still has build errors after "
                 f"{state.get('fix_attempts', 0)} fix attempts. Ask me to fix it, or try the Quality strategy.")
    if state.get("preview_url"):
        await _emit(config)({"type": "preview", "url": state["preview_url"]})
    await _stage(config, "preview", "done" if state.get("preview_url") else "skipped",
                 "Live preview ready." if state.get("preview_url") else "No preview available.")
    return {"reply": reply}


# ── Graph ────────────────────────────────────────────────────────────────────

def build_graph():
    g = StateGraph(State)
    g.add_node("scout", scout_node)
    g.add_node("classify", classify_node)
    g.add_node("plan", plan_node)
    g.add_node("generate", generate_node)
    g.add_node("edit", edit_node)
    g.add_node("build", build_node)
    g.add_node("fix", fix_node)
    g.add_node("chat", chat_node)
    g.add_node("finalize", finalize_node)

    g.add_edge(START, "scout")
    g.add_edge("scout", "classify")
    g.add_conditional_edges("classify", route_intent, {"plan": "plan", "edit": "edit", "chat": "chat"})
    g.add_edge("plan", "generate")
    g.add_edge("generate", "build")
    g.add_edge("edit", "build")
    g.add_conditional_edges("build", route_build, {"fix": "fix", "finalize": "finalize"})
    g.add_edge("fix", "build")
    g.add_edge("finalize", END)
    g.add_edge("chat", END)
    return g.compile()


_graph = None


def get_graph():
    global _graph
    if _graph is None:
        _graph = build_graph()
    return _graph


async def run_pipeline(initial: State, emit: Emit) -> State:
    graph = get_graph()
    result = await graph.ainvoke(initial, config={"configurable": {"emit": emit}, "recursion_limit": 40})
    return result
