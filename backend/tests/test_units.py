"""Unit tests for path safety, parsing, the model catalog and scout scoring."""

from __future__ import annotations

import pytest

from app.build.files import UnsafePath, extract_json_object, normalize_path, parse_files, safe_join
from app.llm import scout
from app.llm.catalog import is_chat_model, profile_for
from app.llm.providers import DiscoveredModel, ProviderStatus


@pytest.mark.parametrize("bad", ["../x", "/etc/passwd", "C:\\Windows\\x", "a/../../b", "node_modules/x",
                                 "src/../../x", "", "a//b/../../.."])
def test_rejects_unsafe_paths(bad):
    with pytest.raises(UnsafePath):
        normalize_path(bad)


def test_safe_join_stays_inside(tmp_path):
    assert safe_join(tmp_path, "src/App.tsx") == (tmp_path / "src" / "App.tsx").resolve()
    with pytest.raises(UnsafePath):
        safe_join(tmp_path, "../outside.txt")


def test_parse_files_strips_fences_and_skips_bad_paths():
    text = '<file path="src/App.tsx">\n```tsx\nexport default 1;\n```\n</file>\n<file path="../evil">x</file>'
    files = parse_files(text)
    assert files == {"src/App.tsx": "export default 1;\n"}


def test_extract_json_from_chatter():
    assert extract_json_object('Sure! ```json\n{"intent": "frontend"}\n```') == {"intent": "frontend"}
    assert extract_json_object('blah {"a": {"b": "}"}} tail') == {"a": {"b": "}"}}
    assert extract_json_object("no json") == {}


def test_catalog_profiles():
    assert profile_for("openai/gpt-oss-120b", "groq").open_source
    assert profile_for("claude-opus-5-5", "anthropic").coding == 10
    assert profile_for("qwen2.5-coder:7b", "ollama").cost == 0
    assert profile_for("something-new", "openai").family == "Unknown model"
    assert not is_chat_model("whisper-large-v3")
    assert is_chat_model("moonshotai/kimi-k2-instruct")


def test_complexity():
    assert scout.estimate_complexity("calculator") == "simple"
    assert scout.estimate_complexity("admin dashboard with login, charts and a database api") == "complex"


async def test_scout_ranks_and_falls_back(monkeypatch):
    statuses = [
        ProviderStatus("groq", "Groq", True, True, models=[
            DiscoveredModel("groq", "openai/gpt-oss-120b", True), DiscoveredModel("groq", "openai/gpt-oss-20b", True)]),
        ProviderStatus("anthropic", "Anthropic", True, True, models=[DiscoveredModel("anthropic", "claude-sonnet-5-5")]),
        ProviderStatus("openai", "OpenAI", False, False),
    ]

    async def fake_discover_all(force=False):
        return statuses

    async def fake_ping(c, timeout=25):
        return (c.model != "claude-sonnet-5-5", 0.5)  # pretend the Anthropic key is broken

    monkeypatch.setattr(scout, "discover_all", fake_discover_all)
    monkeypatch.setattr(scout, "ping", fake_ping)

    sel = await scout.select_models("build a kanban board with charts", "quality")
    assert sel.roles["coder"].primary.model == "openai/gpt-oss-120b"
    assert all(c.model != "claude-sonnet-5-5" for c in sel.chain("coder"))

    async def all_ok(c, timeout=25):
        return (True, 1.0)

    monkeypatch.setattr(scout, "ping", all_ok)
    sel = await scout.select_models("build a kanban board with charts", "quality")
    assert sel.roles["coder"].primary.model == "claude-sonnet-5-5"
    assert sel.roles["coder"].fallbacks[0].provider == "groq"  # different provider first

    sel = await scout.select_models("tiny calculator", "free")
    assert all(c.free for c in sel.chain("coder"))
