"""
SQLite persistence for projects, LLM-call metrics and build results.

Uses the standard-library sqlite3 module; every call runs in a worker thread
(`asyncio.to_thread`) so the event loop is never blocked.
"""

from __future__ import annotations

import asyncio
import json
import sqlite3
import time
from contextlib import contextmanager
from typing import Any, Iterator

from app.config import get_settings

SCHEMA = """
CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    prompt TEXT NOT NULL,
    intent TEXT,
    status TEXT NOT NULL,
    created_at REAL NOT NULL,
    updated_at REAL NOT NULL,
    files_json TEXT NOT NULL DEFAULT '{}',
    selection_json TEXT NOT NULL DEFAULT '{}',
    history_json TEXT NOT NULL DEFAULT '[]',
    title TEXT,
    build_ok INTEGER,
    fix_attempts INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS llm_calls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT,
    role TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    success INTEGER NOT NULL,
    latency REAL NOT NULL,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    fallback_used INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    created_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS builds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL,
    attempt INTEGER NOT NULL,
    ok INTEGER NOT NULL,
    duration REAL NOT NULL,
    errors TEXT,
    created_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_calls_created ON llm_calls(created_at);
CREATE INDEX IF NOT EXISTS idx_projects_updated ON projects(updated_at);
"""


@contextmanager
def _connect() -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(get_settings().db_path, timeout=10)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db() -> None:
    with _connect() as c:
        c.executescript(SCHEMA)


async def _run(fn, *args):
    return await asyncio.to_thread(fn, *args)


# ── Projects ─────────────────────────────────────────────────────────────────

def _upsert_project(p: dict[str, Any]) -> None:
    now = time.time()
    with _connect() as c:
        c.execute(
            """INSERT INTO projects (id, name, prompt, intent, status, created_at, updated_at,
                                     files_json, selection_json, history_json, title, build_ok, fix_attempts)
               VALUES (:id, :name, :prompt, :intent, :status, :now, :now,
                       :files_json, :selection_json, :history_json, :title, :build_ok, :fix_attempts)
               ON CONFLICT(id) DO UPDATE SET
                 name=excluded.name, intent=excluded.intent, status=excluded.status,
                 updated_at=excluded.updated_at, files_json=excluded.files_json,
                 selection_json=excluded.selection_json, history_json=excluded.history_json,
                 title=excluded.title, build_ok=excluded.build_ok,
                 fix_attempts=excluded.fix_attempts""",
            {
                "id": p["id"],
                "name": p.get("name") or "untitled",
                "prompt": p.get("prompt", ""),
                "intent": p.get("intent"),
                "status": p.get("status", "running"),
                "now": now,
                "files_json": json.dumps(p.get("files", {})),
                "selection_json": json.dumps(p.get("selection", {})),
                "history_json": json.dumps(p.get("history", [])[-40:]),
                "title": p.get("title"),
                "build_ok": None if p.get("build_ok") is None else int(bool(p["build_ok"])),
                "fix_attempts": int(p.get("fix_attempts", 0)),
            },
        )


async def save_project(p: dict[str, Any]) -> None:
    await _run(_upsert_project, p)


def _row_to_project(r: sqlite3.Row, with_files: bool) -> dict[str, Any]:
    d = dict(r)
    files = json.loads(d.pop("files_json") or "{}")
    d["selection"] = json.loads(d.pop("selection_json") or "{}")
    history = json.loads(d.pop("history_json") or "[]")
    d["file_count"] = len(files)
    if with_files:
        d["files"] = files
        d["history"] = history
    d["build_ok"] = None if d["build_ok"] is None else bool(d["build_ok"])
    return d


def _list_projects(limit: int) -> list[dict[str, Any]]:
    with _connect() as c:
        rows = c.execute(
            "SELECT * FROM projects ORDER BY updated_at DESC LIMIT ?", (limit,)
        ).fetchall()
    return [_row_to_project(r, with_files=False) for r in rows]


async def list_projects(limit: int = 50) -> list[dict[str, Any]]:
    return await _run(_list_projects, limit)


def _get_project(pid: str) -> dict[str, Any] | None:
    with _connect() as c:
        r = c.execute("SELECT * FROM projects WHERE id = ?", (pid,)).fetchone()
    return _row_to_project(r, with_files=True) if r else None


async def get_project(pid: str) -> dict[str, Any] | None:
    return await _run(_get_project, pid)


def _delete_project(pid: str) -> None:
    with _connect() as c:
        c.execute("DELETE FROM projects WHERE id = ?", (pid,))
        c.execute("DELETE FROM builds WHERE project_id = ?", (pid,))


async def delete_project(pid: str) -> None:
    await _run(_delete_project, pid)


# ── Metrics ──────────────────────────────────────────────────────────────────

def _record_call(m: dict[str, Any]) -> None:
    with _connect() as c:
        c.execute(
            """INSERT INTO llm_calls (project_id, role, provider, model, success, latency,
                                      input_tokens, output_tokens, fallback_used, error, created_at)
               VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
            (
                m.get("project_id"),
                m.get("role", ""),
                m.get("provider", ""),
                m.get("model", ""),
                int(bool(m.get("success"))),
                float(m.get("latency", 0.0)),
                int(m.get("input_tokens", 0)),
                int(m.get("output_tokens", 0)),
                int(bool(m.get("fallback_used"))),
                (m.get("error") or "")[:500] or None,
                time.time(),
            ),
        )


async def record_call(m: dict[str, Any]) -> None:
    await _run(_record_call, m)


def _record_build(pid: str, attempt: int, ok: bool, duration: float, errors: str) -> None:
    with _connect() as c:
        c.execute(
            "INSERT INTO builds (project_id, attempt, ok, duration, errors, created_at) VALUES (?,?,?,?,?,?)",
            (pid, attempt, int(ok), duration, errors[:4000] or None, time.time()),
        )


async def record_build(pid: str, attempt: int, ok: bool, duration: float, errors: str) -> None:
    await _run(_record_build, pid, attempt, ok, duration, errors)


def _summary() -> dict[str, Any]:
    with _connect() as c:
        totals = dict(
            c.execute(
                """SELECT COUNT(*) AS calls, COALESCE(SUM(success),0) AS ok,
                          COALESCE(SUM(input_tokens),0) AS input_tokens,
                          COALESCE(SUM(output_tokens),0) AS output_tokens,
                          COALESCE(AVG(latency),0) AS avg_latency,
                          COALESCE(SUM(fallback_used),0) AS fallbacks
                   FROM llm_calls"""
            ).fetchone()
        )
        by_model = [
            dict(r)
            for r in c.execute(
                """SELECT provider, model, COUNT(*) AS calls, SUM(success) AS ok,
                          SUM(input_tokens + output_tokens) AS tokens, AVG(latency) AS avg_latency
                   FROM llm_calls GROUP BY provider, model ORDER BY calls DESC LIMIT 20"""
            )
        ]
        by_role = [
            dict(r)
            for r in c.execute(
                """SELECT role, COUNT(*) AS calls, AVG(latency) AS avg_latency,
                          SUM(input_tokens + output_tokens) AS tokens
                   FROM llm_calls GROUP BY role ORDER BY calls DESC"""
            )
        ]
        projects = dict(
            c.execute(
                """SELECT COUNT(*) AS total,
                          COALESCE(SUM(CASE WHEN build_ok = 1 THEN 1 ELSE 0 END),0) AS built_ok,
                          COALESCE(SUM(CASE WHEN build_ok = 0 THEN 1 ELSE 0 END),0) AS built_failed,
                          COALESCE(AVG(fix_attempts),0) AS avg_fix_attempts
                   FROM projects"""
            ).fetchone()
        )
        first_try = c.execute(
            "SELECT COUNT(*) FROM projects WHERE build_ok = 1 AND fix_attempts = 0"
        ).fetchone()[0]
        recent = [
            dict(r)
            for r in c.execute(
                """SELECT role, provider, model, success, latency, input_tokens, output_tokens,
                          fallback_used, created_at
                   FROM llm_calls ORDER BY id DESC LIMIT 40"""
            )
        ]
    projects["first_try_ok"] = first_try
    return {"totals": totals, "by_model": by_model, "by_role": by_role, "projects": projects, "recent": recent}


async def metrics_summary() -> dict[str, Any]:
    return await _run(_summary)
