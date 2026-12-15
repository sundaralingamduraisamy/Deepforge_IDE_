"""
Writes generated projects to disk and proves they build.

Frontend (React/TS):  tsc --noEmit  →  vite build   (real compiler errors)
Python backend:       py_compile on every .py file
Node backend:         node --check on every .js/.mjs/.cjs file
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import shutil
import subprocess
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path

from app.build.files import safe_join
from app.build.template import template_hash, template_package_json
from app.config import get_settings

logger = logging.getLogger(__name__)

_ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")


@dataclass
class CheckResult:
    ok: bool
    stage: str
    errors: str = ""
    log: str = ""
    duration: float = 0.0
    skipped: bool = False


@dataclass
class BuildReport:
    ok: bool
    checks: list[CheckResult] = field(default_factory=list)
    duration: float = 0.0
    preview_ready: bool = False

    @property
    def errors(self) -> str:
        return "\n\n".join(f"[{c.stage}]\n{c.errors}" for c in self.checks if not c.ok and c.errors)


# ── helpers ──────────────────────────────────────────────────────────────────

def _run(cmd: list[str], cwd: Path, timeout: int) -> tuple[int, str]:
    try:
        p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout,
                           encoding="utf-8", errors="replace")
        return p.returncode, _ANSI.sub("", (p.stdout or "") + (p.stderr or ""))
    except subprocess.TimeoutExpired:
        return 124, f"Timed out after {timeout}s: {' '.join(cmd[:3])}"
    except FileNotFoundError as e:
        return 127, f"Command not found: {e}"


def node_bin() -> str | None:
    return shutil.which("node")


def npm_bin() -> str | None:
    return shutil.which("npm")


def _trim(text: str, limit: int = 6000) -> str:
    text = text.strip()
    return text if len(text) <= limit else text[:limit] + "\n… (truncated)"


# ── template install ─────────────────────────────────────────────────────────

_template_lock = asyncio.Lock()
template_state: dict = {"status": "unknown", "message": ""}


def _template_ready(tpl: Path) -> bool:
    stamp = tpl / ".installed"
    return (tpl / "node_modules" / "vite").exists() and stamp.exists() and stamp.read_text().strip() == template_hash()


async def ensure_template() -> bool:
    """Install the shared React toolchain once. Safe to call many times."""
    s = get_settings()
    if s.skip_build:
        template_state.update(status="skipped", message="Builds disabled (SKIP_BUILD=true)")
        return False
    async with _template_lock:
        tpl = s.template_dir
        if _template_ready(tpl):
            template_state.update(status="ready", message="React toolchain ready")
            return True
        npm = npm_bin()
        if not npm or not node_bin():
            template_state.update(status="missing-node",
                                  message="Node.js 20+ is required to build generated projects. Install it from nodejs.org.")
            return False
        tpl.mkdir(parents=True, exist_ok=True)
        (tpl / "package.json").write_text(json.dumps(template_package_json(), indent=2), encoding="utf-8")
        template_state.update(status="installing", message="Installing React toolchain (first run only)…")
        logger.info("Installing generated-project template in %s", tpl)
        code, out = await asyncio.to_thread(
            _run, [npm, "install", "--no-audit", "--no-fund", "--loglevel=error"], tpl,
            s.npm_install_timeout_seconds)
        if code != 0:
            template_state.update(status="error", message=_trim(out, 1500))
            logger.error("Template install failed: %s", out[-2000:])
            return False
        (tpl / ".installed").write_text(template_hash())
        template_state.update(status="ready", message="React toolchain ready")
        return True


# ── workspace ────────────────────────────────────────────────────────────────

def workspace_dir(project_id: str) -> Path:
    if not re.fullmatch(r"[a-f0-9\-]{8,64}", project_id):
        raise ValueError("Invalid project id")
    return get_settings().workspaces_dir / project_id


def write_workspace(project_id: str, files: dict[str, str]) -> Path:
    """Replace the workspace contents with `files` (node_modules is never written here)."""
    ws = workspace_dir(project_id)
    if ws.exists():
        for child in ws.iterdir():
            if child.is_dir():
                shutil.rmtree(child, ignore_errors=True)
            else:
                child.unlink(missing_ok=True)
    ws.mkdir(parents=True, exist_ok=True)
    for rel, content in files.items():
        target = safe_join(ws, rel)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")
    return ws


def remove_workspace(project_id: str) -> None:
    shutil.rmtree(workspace_dir(project_id), ignore_errors=True)


# ── checks ───────────────────────────────────────────────────────────────────

def _check_typescript(ws: Path, tpl: Path, timeout: int) -> CheckResult:
    start = time.perf_counter()
    tsc = tpl / "node_modules" / "typescript" / "bin" / "tsc"
    code, out = _run([node_bin() or "node", str(tsc), "-p", "tsconfig.json", "--noEmit", "--pretty", "false"],
                     ws, timeout)
    errors = "\n".join(line for line in out.splitlines() if "error TS" in line) or out
    return CheckResult(code == 0, "typescript", "" if code == 0 else _trim(errors), _trim(out, 3000),
                       time.perf_counter() - start)


def _check_vite(ws: Path, tpl: Path, timeout: int) -> CheckResult:
    start = time.perf_counter()
    vite = tpl / "node_modules" / "vite" / "bin" / "vite.js"
    code, out = _run([node_bin() or "node", str(vite), "build", "--logLevel", "warn"], ws, timeout)
    ok = code == 0 and (ws / "dist" / "index.html").exists()
    return CheckResult(ok, "vite build", "" if ok else _trim(out), _trim(out, 3000), time.perf_counter() - start)


def _check_python(ws: Path, files: list[str], timeout: int) -> CheckResult:
    start = time.perf_counter()
    errs = []
    for rel in files:
        code, out = _run([sys.executable, "-m", "py_compile", rel], ws, timeout)
        if code != 0:
            errs.append(out.strip())
    return CheckResult(not errs, "python compile", _trim("\n".join(errs)), "", time.perf_counter() - start)


def _check_node(ws: Path, files: list[str], timeout: int) -> CheckResult:
    start = time.perf_counter()
    errs = []
    for rel in files:
        code, out = _run([node_bin() or "node", "--check", rel], ws, timeout)
        if code != 0:
            errs.append(f"{rel}:\n{out.strip()}")
    return CheckResult(not errs, "node syntax", _trim("\n".join(errs)), "", time.perf_counter() - start)


def _static_checks(files: dict[str, str], has_frontend: bool) -> CheckResult:
    """Cheap checks that work even without Node installed."""
    errs = []
    if has_frontend:
        app = files.get("src/App.tsx", "")
        if not app:
            errs.append("src/App.tsx is missing.")
        elif "export default" not in app:
            errs.append("src/App.tsx must have a default export (export default App).")
    for path, content in files.items():
        if path.endswith((".ts", ".tsx", ".js", ".jsx")):
            for m in re.finditer(r"from\s+['\"](\.{1,2}/[^'\"]+)['\"]", content):
                spec = m.group(1)
                base = (Path(path).parent / spec).as_posix()
                import posixpath
                base = posixpath.normpath(base)
                candidates = [base] + [base + ext for ext in (".ts", ".tsx", ".js", ".jsx", ".css", ".json")] + \
                             [base + "/index" + ext for ext in (".ts", ".tsx", ".js", ".jsx")]
                if not any(c in files for c in candidates):
                    errs.append(f"{path}: imports '{spec}' but no such file was generated.")
    return CheckResult(not errs, "static checks", "\n".join(errs))


async def build_project(project_id: str, files: dict[str, str]) -> BuildReport:
    """Write the project and run every applicable check."""
    s = get_settings()
    start = time.perf_counter()
    ws = await asyncio.to_thread(write_workspace, project_id, files)
    has_frontend = "src/App.tsx" in files or any(f.startswith("src/") for f in files)
    report = BuildReport(ok=True)

    static = _static_checks(files, has_frontend)
    report.checks.append(static)

    py_files = [f for f in files if f.endswith(".py")]
    js_backend = [f for f in files if f.endswith((".js", ".mjs", ".cjs")) and not f.startswith("src/")
                  and f not in ("vite.config.js",)]
    if py_files:
        report.checks.append(await asyncio.to_thread(_check_python, ws, py_files, 60))
    if js_backend and node_bin():
        report.checks.append(await asyncio.to_thread(_check_node, ws, js_backend, 60))

    if has_frontend and static.ok:
        if s.skip_build:
            report.checks.append(CheckResult(True, "vite build", skipped=True, log="Build skipped (SKIP_BUILD)"))
        elif not await ensure_template():
            report.checks.append(CheckResult(True, "vite build", skipped=True, log=template_state["message"]))
        else:
            tpl = s.template_dir
            ts = await asyncio.to_thread(_check_typescript, ws, tpl, s.build_timeout_seconds)
            report.checks.append(ts)
            if ts.ok:
                vb = await asyncio.to_thread(_check_vite, ws, tpl, s.build_timeout_seconds)
                report.checks.append(vb)
                report.preview_ready = vb.ok

    report.ok = all(c.ok for c in report.checks)
    report.duration = time.perf_counter() - start
    return report
