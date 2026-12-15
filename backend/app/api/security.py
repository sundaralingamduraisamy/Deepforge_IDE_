"""Optional shared-token protection for the API and WebSocket."""

from __future__ import annotations

import secrets as pysecrets

from fastapi import Header, HTTPException, WebSocket, status

from app.config import get_settings


def _valid(token: str | None) -> bool:
    expected = get_settings().access_token
    if not expected:
        return True
    return bool(token) and pysecrets.compare_digest(token, expected)


async def require_token(authorization: str | None = Header(default=None)) -> None:
    token = authorization.removeprefix("Bearer ").strip() if authorization else None
    if not _valid(token):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing or invalid access token")


def websocket_allowed(ws: WebSocket) -> bool:
    return _valid(ws.query_params.get("token"))
