"""
WebSocket session: one connection per browser tab, many runs per connection.

Client → server
    {"type": "run", "prompt": str, "strategy": "balanced|quality|speed|free", "project_id": str|null}
    {"type": "cancel"}
Server → client
    stage | selection | llm | progress | plan | files | build | preview | chat | complete | error
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
import uuid

from fastapi import APIRouter, WebSocket, WebSocketDisconnect, status

from app.agents.pipeline import run_pipeline
from app.api.security import websocket_allowed
from app.llm.invoke import AllModelsFailed
from app.llm.scout import NoModelsAvailable
from app.store import db

logger = logging.getLogger(__name__)
router = APIRouter()

MAX_PROMPT = 8000


async def _run(ws: WebSocket, msg: dict, send) -> None:
    prompt = str(msg.get("prompt", "")).strip()[:MAX_PROMPT]
    if not prompt:
        await send({"type": "error", "message": "Please describe what you want to build."})
        return
    strategy = str(msg.get("strategy", "balanced"))
    pid = msg.get("project_id")
    existing = await db.get_project(pid) if pid else None
    if not existing:
        pid = str(uuid.uuid4())

    history = list(existing.get("history", [])) if existing else []
    history.append({"role": "user", "content": prompt, "at": time.time()})
    record = {
        "id": pid,
        "name": existing["name"] if existing else "untitled",
        "title": existing.get("title") if existing else None,
        "prompt": existing["prompt"] if existing else prompt,
        "intent": existing.get("intent") if existing else None,
        "status": "running",
        "files": existing["files"] if existing else {},
        "selection": existing.get("selection", {}) if existing else {},
        "history": history,
        "build_ok": existing.get("build_ok") if existing else None,
        "fix_attempts": existing.get("fix_attempts", 0) if existing else 0,
    }
    await db.save_project(record)
    await send({"type": "started", "project_id": pid, "prompt": prompt})

    initial = {
        "project_id": pid,
        "prompt": prompt,
        "strategy": strategy,
        "history": history[:-1],
        "files": record["files"],
        "has_project": bool(record["files"]),
        "name": existing["name"] if existing else "",
        "title": record["title"] or "",
    }
    try:
        result = await run_pipeline(initial, send)
    except (NoModelsAvailable, AllModelsFailed) as e:
        record["status"] = "failed"
        record["history"].append({"role": "assistant", "content": f"Run failed: {e}", "at": time.time()})
        await db.save_project(record)
        await send({"type": "error", "message": str(e), "project_id": pid})
        return

    reply = result.get("reply", "")
    record.update(
        name=result.get("name") or record["name"],
        title=result.get("title") or record["title"],
        intent=result.get("intent") if result.get("intent") != "chat" else (record["intent"] or "chat"),
        files=result.get("files", record["files"]),
        selection=result["selection"].to_dict() if result.get("selection") else record["selection"],
        status="ready" if result.get("build_ok") or result.get("intent") == "chat" else "failed",
        build_ok=result.get("build_ok", record["build_ok"]),
        fix_attempts=result.get("fix_attempts", record["fix_attempts"]),
    )
    record["history"].append({"role": "assistant", "content": reply, "at": time.time()})
    await db.save_project(record)
    await send({"type": "chat", "content": reply})
    await send({"type": "complete", "project": await db.get_project(pid),
                "preview_url": result.get("preview_url", "")})


@router.websocket("/ws")
async def session(ws: WebSocket) -> None:
    if not websocket_allowed(ws):
        await ws.close(code=status.WS_1008_POLICY_VIOLATION)
        return
    await ws.accept()
    send_lock = asyncio.Lock()
    current: asyncio.Task | None = None

    async def send(event: dict) -> None:
        async with send_lock:
            try:
                await ws.send_json(event)
            except (RuntimeError, WebSocketDisconnect):
                pass

    async def guarded(msg: dict) -> None:
        try:
            await _run(ws, msg, send)
        except asyncio.CancelledError:
            await send({"type": "error", "message": "Run cancelled."})
            raise
        except Exception as e:  # noqa: BLE001
            logger.exception("Pipeline failed")
            await send({"type": "error", "message": f"Pipeline failed: {e}"})

    try:
        while True:
            raw = await ws.receive_text()
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                await send({"type": "error", "message": "Invalid message."})
                continue
            kind = msg.get("type")
            if kind == "ping":
                await send({"type": "pong"})
            elif kind == "cancel":
                if current and not current.done():
                    current.cancel()
            elif kind == "run":
                if current and not current.done():
                    await send({"type": "error", "message": "A run is already in progress."})
                    continue
                current = asyncio.create_task(guarded(msg))
            else:
                await send({"type": "error", "message": f"Unknown message type: {kind}"})
    except WebSocketDisconnect:
        pass
    finally:
        if current and not current.done():
            current.cancel()
