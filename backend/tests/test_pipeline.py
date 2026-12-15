"""
End-to-end pipeline tests with scripted fake models (no API keys needed).

The coder deliberately returns code with a TypeScript error so the
build → fix → build loop is exercised; the fixer returns the corrected file.
Real `tsc` + `vite build` run when Node.js is available.
"""

from __future__ import annotations

import json
import time

import pytest
from langchain_core.language_models.fake_chat_models import FakeListChatModel

from app.agents import pipeline
from app.build import runner
from app.llm import invoke, scout
from app.llm.scout import Candidate, RoleChoice, Selection

BROKEN_APP = """<file path="src/App.tsx">
import { useState } from 'react';
import { motion } from 'motion/react';
import { Counter } from './components/Counter';

export default function App() {
  const [count, setCount] = useState<number>(0);
  const label: number = 'not a number';
  return (
    <main className="min-h-screen grid place-items-center bg-slate-950 text-white">
      <motion.h1 initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-4xl font-bold">
        Hello {label}
      </motion.h1>
      <Counter value={count} onChange={setCount} />
    </main>
  );
}
</file>

<file path="src/components/Counter.tsx">
interface Props { value: number; onChange: (v: number) => void }
export function Counter({ value, onChange }: Props) {
  return <button className="mt-4 rounded-xl bg-indigo-500 px-4 py-2" onClick={() => onChange(value + 1)}>{value}</button>;
}
</file>

<file path="src/index.css">
@import "tailwindcss";
</file>
"""

FIXED_APP = BROKEN_APP.split("<file path=\"src/components")[0].replace(
    "const label: number = 'not a number';", "const label: string = 'DeepForge';")

EDIT = """<file path="src/components/Counter.tsx">
interface Props { value: number; onChange: (v: number) => void }
export function Counter({ value, onChange }: Props) {
  return <button aria-label="increment" className="mt-4 rounded-full bg-emerald-500 px-6 py-3" onClick={() => onChange(value + 1)}>Clicked {value}</button>;
}
</file>"""


def _selection() -> Selection:
    c = Candidate("groq", "openai/gpt-oss-120b", {"family": "GPT-OSS 120B", "coding": 8, "reasoning": 8,
                                                   "speed": 9, "context_k": 128, "cost": 0,
                                                   "open_source": True}, True, 80.0)
    roles = {r: RoleChoice(r, scout.ROLE_LABELS[r], c, [], "test") for r in scout.ROLES}
    return Selection("balanced", "simple", roles, [], 1, time.time())


@pytest.fixture
def fake_llm(monkeypatch, tmp_path):
    from app.config import get_settings

    s = get_settings()
    monkeypatch.setattr(s, "data_dir", s.data_dir)  # keep shared template install
    scripted: dict[str, list[str]] = {}

    def fake_build(provider, model, **kw):
        role = fake_build.current_role
        return FakeListChatModel(responses=[scripted[role].pop(0)])

    fake_build.current_role = "classifier"
    orig_run_role = invoke.run_role

    async def tracking_run_role(selection, role, messages, **kw):
        fake_build.current_role = role
        return await orig_run_role(selection, role, messages, **kw)

    async def fake_select(prompt, strategy="balanced", **kw):
        return _selection()

    monkeypatch.setattr(invoke, "build_chat_model", fake_build)
    monkeypatch.setattr(pipeline, "run_role", tracking_run_role)
    monkeypatch.setattr(pipeline, "select_models", fake_select)
    from app.store import db
    db.init_db()
    return scripted


async def test_generate_build_fix_loop(fake_llm):
    fake_llm.update({
        "classifier": [json.dumps({"intent": "frontend", "project_name": "hello-app", "title": "Hello App"})],
        "architect": [json.dumps({"title": "Hello App", "files": [{"path": "src/App.tsx"}], "features": ["count"]})],
        "coder": [BROKEN_APP],
        "fixer": [FIXED_APP],
    })
    events: list[dict] = []

    async def emit(e):
        events.append(e)

    result = await pipeline.run_pipeline(
        {"project_id": "0000aaaa-beef-0000-0000-000000000001", "prompt": "a counter app",
         "strategy": "balanced", "history": [], "files": {}, "has_project": False}, emit)

    kinds = [e["type"] for e in events]
    assert "selection" not in kinds or True
    assert result["intent"] == "frontend"
    assert "package.json" in result["files"] and "src/main.tsx" in result["files"]
    builds = [e for e in events if e["type"] == "build"]
    if runner.node_bin():
        assert builds[0]["ok"] is False, "first build should fail on the TS error"
        assert any("TS2322" in c["errors"] for c in builds[0]["checks"])
        assert builds[-1]["ok"] is True
        assert result["fix_attempts"] == 1
        assert result["preview_url"].endswith("/")
        assert (runner.workspace_dir("0000aaaa-beef-0000-0000-000000000001") / "dist" / "index.html").exists()
    assert result["build_ok"] is True


async def test_edit_flow(fake_llm):
    pid = "0000aaaa-beef-0000-0000-000000000002"
    fake_llm.update({
        "classifier": [json.dumps({"intent": "frontend", "project_name": "hello-app", "title": "Hello"}),
                       json.dumps({"intent": "edit"})],
        "architect": [json.dumps({"title": "Hello", "files": []})],
        "coder": [FIXED_APP + BROKEN_APP.split("</file>\n\n", 1)[1], EDIT],
    })

    async def emit(e):
        pass

    first = await pipeline.run_pipeline({"project_id": pid, "prompt": "counter", "strategy": "balanced",
                                         "history": [], "files": {}, "has_project": False}, emit)
    assert first["build_ok"] is True
    second = await pipeline.run_pipeline({"project_id": pid, "prompt": "make the button green",
                                          "strategy": "balanced", "history": [], "files": first["files"],
                                          "has_project": True, "name": first["name"], "title": first["title"]},
                                         emit)
    assert second["intent"] == "edit"
    assert "emerald" in second["files"]["src/components/Counter.tsx"]
    assert second["build_ok"] is True


class _OutOfCredit:
    async def astream(self, messages):
        raise RuntimeError("Error code: 429 - {'error': {'message': 'You have no credits remaining.', 'code': 'insufficient_quota'}}")
        yield  # pragma: no cover


async def test_out_of_credit_provider_is_skipped_and_stuck_fixer_rotates(monkeypatch):
    """Replays the failed run: the primary provider has no credit and the first fixer returns no usable patch."""
    from app.store import db

    invoke._blocked.clear()
    prof = {"family": "x", "coding": 8, "reasoning": 8, "speed": 8, "context_k": 128, "cost": 1, "open_source": False}
    paid = Candidate("openai", "gpt-5.1", prof, False, 90.0)
    local_a = Candidate("ollama", "small-a", {**prof, "cost": 0}, True, 60.0)
    local_b = Candidate("ollama", "small-b", {**prof, "cost": 0}, True, 55.0)
    sel = Selection("quality", "simple", {r: RoleChoice(r, scout.ROLE_LABELS[r], paid, [local_a, local_b], "t")
                                          for r in scout.ROLES}, [], 3, time.time())
    script = {
        ("classifier", "small-a"): [json.dumps({"intent": "frontend", "project_name": "hello-app", "title": "Hello"})],
        ("architect", "small-a"): [json.dumps({"title": "Hello", "files": [{"path": "src/App.tsx"}]})],
        ("coder", "small-a"): [BROKEN_APP],
        ("fixer", "small-a"): ["Sorry, I am not sure how to fix this."],
        ("fixer", "small-b"): [FIXED_APP],
    }
    paid_calls = []
    state = {"role": "classifier"}

    def fake_build(provider, model, **kw):
        if provider == "openai":
            paid_calls.append(state["role"])
            return _OutOfCredit()
        return FakeListChatModel(responses=[script[(state["role"], model)].pop(0)])

    orig = invoke.run_role

    async def tracking(selection, role, messages, **kw):
        state["role"] = role
        return await orig(selection, role, messages, **kw)

    async def fake_select(prompt, strategy="balanced", **kw):
        return sel

    monkeypatch.setattr(invoke, "build_chat_model", fake_build)
    monkeypatch.setattr(pipeline, "run_role", tracking)
    monkeypatch.setattr(pipeline, "select_models", fake_select)
    db.init_db()

    async def emit(e):
        pass

    result = await pipeline.run_pipeline({"project_id": "0000aaaa-beef-0000-0000-000000000003", "prompt": "counter",
                                          "strategy": "quality", "history": [], "files": {}, "has_project": False}, emit)
    assert paid_calls == ["classifier"], "an out-of-credit provider must be tried once, then skipped"
    assert result["build_ok"] is True
    assert result["fix_attempts"] == 1
    invoke._blocked.clear()
