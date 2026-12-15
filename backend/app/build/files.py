"""
Parsing generated files out of model output, and keeping file paths safe.

Models answer in a tagged format that survives code containing quotes, braces
and backticks (unlike JSON):

    <file path="src/App.tsx">
    ...code...
    </file>
"""

from __future__ import annotations

import posixpath
import re
from pathlib import Path

_FILE_RE = re.compile(r'<file\s+path\s*=\s*["\']([^"\']+)["\']\s*>\s*\n?(.*?)</file>', re.DOTALL | re.IGNORECASE)
_FENCE_START = re.compile(r"^\s*```[\w.+-]*\s*\n")
_FENCE_END = re.compile(r"\n\s*```\s*$")
_SAFE_PART = re.compile(r"^[A-Za-z0-9._@\-\[\]() +]+$")
_DELETE_RE = re.compile(r'<delete\s+path\s*=\s*["\']([^"\']+)["\']\s*/?>', re.IGNORECASE)

MAX_FILES = 80
MAX_FILE_BYTES = 400_000


class UnsafePath(ValueError):
    pass


def normalize_path(path: str) -> str:
    """Return a clean relative POSIX path, or raise UnsafePath."""
    p = path.strip().replace("\\", "/")
    while p.startswith("./"):
        p = p[2:]
    if not p or p.startswith("/") or re.match(r"^[A-Za-z]:", p):
        raise UnsafePath(f"Absolute paths are not allowed: {path!r}")
    norm = posixpath.normpath(p)
    parts = norm.split("/")
    if norm.startswith("..") or any(part in ("..", "") for part in parts):
        raise UnsafePath(f"Path escapes the project: {path!r}")
    if any(not _SAFE_PART.match(part) for part in parts):
        raise UnsafePath(f"Path has unsupported characters: {path!r}")
    if parts[0] in ("node_modules", "dist", ".git"):
        raise UnsafePath(f"Reserved folder: {path!r}")
    return norm


def safe_join(root: Path, rel: str) -> Path:
    """Join a relative path to root and verify the result stays inside root."""
    target = (root / normalize_path(rel)).resolve()
    root_r = root.resolve()
    if root_r != target and root_r not in target.parents:
        raise UnsafePath(f"Path escapes the project: {rel!r}")
    return target


def _strip_fences(body: str) -> str:
    body = _FENCE_START.sub("", body, count=1)
    body = _FENCE_END.sub("", body, count=1)
    return body.rstrip() + "\n"


def parse_files(text: str) -> dict[str, str]:
    """Extract {path: content} from model output. Invalid paths are skipped."""
    files: dict[str, str] = {}
    for raw_path, body in _FILE_RE.findall(text):
        try:
            path = normalize_path(raw_path)
        except UnsafePath:
            continue
        content = _strip_fences(body)
        if len(content.encode("utf-8")) > MAX_FILE_BYTES:
            continue
        files[path] = content
        if len(files) >= MAX_FILES:
            break
    return files


def parse_deletes(text: str) -> list[str]:
    out = []
    for raw in _DELETE_RE.findall(text):
        try:
            out.append(normalize_path(raw))
        except UnsafePath:
            pass
    return out


def extract_json_object(text: str) -> dict:
    """Best-effort JSON object extraction from a model reply."""
    import json

    t = text.strip()
    t = _FENCE_START.sub("", t, count=1)
    t = _FENCE_END.sub("", t, count=1)
    try:
        obj = json.loads(t)
        return obj if isinstance(obj, dict) else {}
    except json.JSONDecodeError:
        pass
    start = t.find("{")
    while start != -1:
        depth = 0
        in_str = False
        esc = False
        for i in range(start, len(t)):
            ch = t[i]
            if in_str:
                if esc:
                    esc = False
                elif ch == "\\":
                    esc = True
                elif ch == '"':
                    in_str = False
                continue
            if ch == '"':
                in_str = True
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    try:
                        obj = json.loads(t[start : i + 1])
                        if isinstance(obj, dict):
                            return obj
                    except json.JSONDecodeError:
                        break
                    break
        start = t.find("{", start + 1)
    return {}


def language_for(path: str) -> str:
    ext = path.rsplit(".", 1)[-1].lower() if "." in path else ""
    return {
        "tsx": "typescript", "ts": "typescript", "jsx": "javascript", "js": "javascript",
        "mjs": "javascript", "cjs": "javascript", "py": "python", "json": "json", "css": "css",
        "html": "html", "md": "markdown", "txt": "plaintext", "toml": "ini", "yml": "yaml",
        "yaml": "yaml", "sql": "sql", "env": "ini",
    }.get(ext, "plaintext")
