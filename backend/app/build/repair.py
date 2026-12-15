"""Deterministic repairs for mistakes language models make again and again.

These run without any LLM call, so they work even when the only model left is a
small local one. Each repair is narrow and safe: it only touches code that would
certainly fail the build, and it records a note saying what it changed.
"""
from __future__ import annotations

import posixpath
import re

CODE_EXT = (".ts", ".tsx", ".js", ".jsx")
RESOLVE_EXT = ("", ".ts", ".tsx", ".js", ".jsx", ".css", ".json")
INDEX_EXT = ("/index.ts", "/index.tsx", "/index.js", "/index.jsx")

_IMPORT_RE = re.compile(r"""(\bfrom\s+|\bimport\s+|\bimport\(\s*)(['"])(\.{1,2}/[^'"]+)\2""")


def _resolves(spec: str, importer: str, files: dict[str, str]) -> bool:
    base = posixpath.normpath(posixpath.join(posixpath.dirname(importer), spec))
    return any(base + e in files for e in RESOLVE_EXT) or any(base + e in files for e in INDEX_EXT)


def _relative(importer: str, target: str) -> str:
    rel = posixpath.relpath(target, posixpath.dirname(importer) or ".")
    return rel if rel.startswith(".") else "./" + rel


def _strip_code_ext(path: str) -> str:
    for e in CODE_EXT:
        if path.endswith(e):
            return path[: -len(e)]
    return path


def _find_target(spec: str, importer: str, files: dict[str, str]) -> str | None:
    """Find the file an import most likely meant, by matching its trailing path segments."""
    want = [p for p in posixpath.normpath(spec).split("/") if p not in (".", "..")]
    if not want:
        return None
    stem = _strip_code_ext(want[-1]) if not want[-1].endswith((".css", ".json")) else want[-1]
    pool = [f for f in files if f != importer and f.startswith("src/")]
    matches = []
    for f in pool:
        no_ext = f if f.endswith((".css", ".json")) else _strip_code_ext(f)
        parts = no_ext.split("/")
        if parts[-1] == "index" and len(parts) > 1:
            parts = parts[:-1]
        if parts[-1] != stem:
            continue
        # how many trailing segments agree (lib/useDarkMode beats some/other/useDarkMode)
        score = 0
        for a, b in zip(reversed(parts), reversed([*want[:-1], stem])):
            if a != b:
                break
            score += 1
        matches.append((score, f))
    if not matches:
        return None
    matches.sort(key=lambda m: -m[0])
    if len(matches) > 1 and matches[0][0] == matches[1][0]:
        return None  # ambiguous, let the fixer model decide
    return matches[0][1]


def fix_relative_imports(files: dict[str, str]) -> tuple[dict[str, str], list[str]]:
    out = dict(files)
    notes: list[str] = []
    for path, content in files.items():
        if not path.endswith(CODE_EXT):
            continue

        def sub(m: re.Match[str], path: str = path) -> str:
            prefix, quote, spec = m.group(1), m.group(2), m.group(3)
            if _resolves(spec, path, files):
                return m.group(0)
            target = _find_target(spec, path, files)
            if not target:
                return m.group(0)
            new = _relative(path, target if target.endswith((".css", ".json")) else _strip_code_ext(target))
            notes.append(f"{path}: import '{spec}' -> '{new}'")
            return f"{prefix}{quote}{new}{quote}"

        fixed = _IMPORT_RE.sub(sub, content)
        # A side-effect CSS import of a file that does not exist anywhere can simply go.
        def drop_css(m: re.Match[str], path: str = path) -> str:
            spec = m.group(2)
            if _resolves(spec, path, out):
                return m.group(0)
            notes.append(f"{path}: removed import of missing stylesheet '{spec}'")
            return ""
        fixed = re.sub(r"""^\s*import\s+(['"])(\.{1,2}/[^'"]+\.css)\1;?\s*$\n?""", drop_css, fixed, flags=re.M)
        if fixed != content:
            out[path] = fixed
    return out, notes


def normalize_css(files: dict[str, str]) -> tuple[dict[str, str], list[str]]:
    """Tailwind v4 only: drop v3 directives and imports that do not exist in v4."""
    out = dict(files)
    notes: list[str] = []
    for path, content in files.items():
        if not (path.startswith("src/") and path.endswith(".css")):
            continue
        fixed = re.sub(r"^\s*@tailwind\s+[\w-]+\s*;?\s*$\n?", "", content, flags=re.M)
        fixed = re.sub(r"""^\s*@import\s+['"]tailwindcss/[\w./-]+['"]\s*;?\s*$\n?""", "", fixed, flags=re.M)
        if path != "src/index.css":
            fixed = re.sub(r"""^\s*@import\s+['"]tailwindcss['"]\s*;?\s*$\n?""", "", fixed, flags=re.M)
        if fixed != content:
            out[path] = fixed
            notes.append(f"{path}: removed Tailwind v3 directives")
    return out, notes


_THEME_BLOCK = re.compile(r"@theme(\s+inline)?\s*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}", re.S)
_COLOR_VALUE = re.compile(r"^\s*(#[0-9a-fA-F]{3,8}|rgba?\(|hsla?\(|oklch\(|oklab\(|color-mix\()")


def fix_theme_blocks(files: dict[str, str]) -> tuple[dict[str, str], list[str]]:
    """Tailwind v4 @theme accepts only --custom-properties and @keyframes: rename bare entries."""
    out = dict(files)
    notes: list[str] = []
    for path, content in files.items():
        if not (path.startswith("src/") and path.endswith(".css")) or "@theme" not in content:
            continue

        def fix_block(m: re.Match[str]) -> str:
            body = m.group(2)

            def fix_decl(d: re.Match[str]) -> str:
                indent, name, value = d.group(1), d.group(2), d.group(3)
                if name.startswith("--"):
                    return d.group(0)
                prefix = "--color-" if _COLOR_VALUE.match(value) and not name.startswith("color-") else "--"
                return f"{indent}{prefix}{name}: {value.strip()};"

            fixed = re.sub(r"(^|[\s{;])([A-Za-z][\w-]*)\s*:\s*([^;{}]+);", fix_decl, body)
            return f"@theme{m.group(1) or ''} {{{fixed}}}"

        fixed = _THEME_BLOCK.sub(fix_block, content)
        if fixed != content:
            out[path] = fixed
            notes.append(f"{path}: renamed @theme entries to --custom-properties")
    return out, notes


def reset_css(files: dict[str, str], errors: str, default_index: str) -> tuple[dict[str, str], list[str]]:
    """Last resort for stylesheet errors: the app keeps every Tailwind class used in its JSX."""
    out = dict(files)
    notes: list[str] = []
    for path in files:
        if path.endswith(".css") and path in errors:
            out[path] = default_index if path == "src/index.css" else ""
            notes.append(f"{path}: reset to a minimal stylesheet (it kept failing the CSS build)")
    return out, notes


def use_hash_router(files: dict[str, str]) -> tuple[dict[str, str], list[str]]:
    """The preview lives under /preview/<id>/, where BrowserRouter matches no route. HashRouter works anywhere."""
    out = dict(files)
    notes: list[str] = []
    for path, content in files.items():
        if not path.endswith(CODE_EXT) or "react-router" not in content:
            continue
        fixed = re.sub(r"\bBrowserRouter\b", "HashRouter", content)
        fixed = re.sub(r"\bcreateBrowserRouter\b", "createHashRouter", fixed)
        fixed = re.sub(r"import\s*\{([^}]*)\}", lambda m: "import {" + ", ".join(dict.fromkeys(
            p.strip() for p in m.group(1).split(",") if p.strip())) + "}", fixed)
        if fixed != content:
            out[path] = fixed
            notes.append(f"{path}: switched to HashRouter so routes work inside the preview")
    return out, notes


def pre_build(files: dict[str, str]) -> tuple[dict[str, str], list[str]]:
    files, a = fix_relative_imports(files)
    files, b = normalize_css(files)
    files, c = fix_theme_blocks(files)
    files, d = use_hash_router(files)
    return files, a + b + c + d


# ── repairs driven by real compiler output ──────────────────────────────────

_UNKNOWN_UTILITY = re.compile(r"Cannot apply unknown utility class [`'\"]?([^`'\"\s]+)")
_LUCIDE_MISSING = re.compile(r"""Module ['"]+lucide-react['"]+ has no exported member ['"]?(\w+)""")


def _remove_apply_class(files: dict[str, str], cls: str) -> tuple[dict[str, str], bool]:
    out = dict(files)
    changed = False
    pat = re.compile(r"@apply\s+([^;]+);")
    for path, content in files.items():
        if not path.endswith(".css"):
            continue

        def sub(m: re.Match[str]) -> str:
            classes = [c for c in m.group(1).split() if c != cls]
            return f"@apply {' '.join(classes)};" if classes else ""

        fixed = pat.sub(sub, content)
        if fixed != content:
            out[path] = fixed
            changed = True
    return out, changed


def _alias_lucide(files: dict[str, str], name: str) -> tuple[dict[str, str], bool]:
    """Swap a non-existent lucide icon for a real one under the same local name, so the code still compiles."""
    out = dict(files)
    changed = False
    imp = re.compile(r"""import\s*\{([^}]*)\}\s*from\s*['"]lucide-react['"]""")
    for path, content in files.items():
        if not path.endswith(CODE_EXT):
            continue

        def sub(m: re.Match[str]) -> str:
            specs = [s.strip() for s in m.group(1).split(",") if s.strip()]
            new = []
            for s in specs:
                head = s.split(" as ")[0].strip()
                if head == name:
                    local = s.split(" as ")[1].strip() if " as " in s else name
                    new.append(f"Circle as {local}")
                else:
                    new.append(s)
            return "import { " + ", ".join(new) + " } from 'lucide-react'"

        fixed = imp.sub(sub, content)
        if fixed != content:
            out[path] = fixed
            changed = True
    return out, changed


_MISSING_NAME = re.compile(r"(src/[\w./-]+\.tsx?)\(\d+,\d+\): error TS2304: Cannot find name '(\w+)'")
_LUCIDE_COMMON = {
    "Plus", "Minus", "Trash", "Trash2", "Check", "X", "Search", "Sun", "Moon", "Edit", "Pencil", "Save", "Star",
    "Heart", "Menu", "Settings", "User", "Calendar", "Clock", "ChevronDown", "ChevronUp", "ChevronLeft",
    "ChevronRight", "ArrowLeft", "ArrowRight", "Filter", "Circle", "CheckCircle", "CheckCircle2", "Loader2",
}


def _exported_names(content: str) -> set[str]:
    names = set(re.findall(r"export\s+(?:default\s+)?(?:async\s+)?(?:function|const|let|class|interface|type|enum)\s+(\w+)", content))
    for group in re.findall(r"export\s*\{([^}]*)\}", content):
        names |= {p.split(" as ")[-1].strip() for p in group.split(",") if p.strip()}
    return names


def add_missing_imports(files: dict[str, str], errors: str) -> tuple[dict[str, str], list[str]]:
    """TS2304 'Cannot find name X': import X from the project file that exports it, or from lucide-react."""
    out = dict(files)
    notes: list[str] = []
    for path, name in dict.fromkeys(_MISSING_NAME.findall(errors)):
        if path not in out:
            continue
        sources = [f for f in files if f != path and f.endswith((".ts", ".tsx")) and name in _exported_names(files[f])]
        if len(sources) == 1:
            src = sources[0]
            is_type = re.search(rf"export\s+(?:interface|type)\s+{name}\b", files[src]) is not None
            is_default = re.search(rf"export\s+default\s+(?:function|class)\s+{name}\b", files[src]) is not None
            spec = _relative(path, _strip_code_ext(src))
            if is_default:
                line = f"import {name} from '{spec}';\n"
            else:
                line = f"import {'type ' if is_type else ''}{{ {name} }} from '{spec}';\n"
        elif name in _LUCIDE_COMMON:
            line = f"import {{ {name} }} from 'lucide-react';\n"
        else:
            continue
        out[path] = line + out[path]
        notes.append(f"{path}: added missing import of {name}")
    return out, notes


def from_errors(files: dict[str, str], errors: str) -> tuple[dict[str, str], list[str]]:
    notes: list[str] = []
    files, imp = add_missing_imports(files, errors)
    notes += imp
    for cls in dict.fromkeys(_UNKNOWN_UTILITY.findall(errors)):
        files, ok = _remove_apply_class(files, cls)
        if ok:
            notes.append(f"removed unknown utility '{cls}' from @apply")
    for name in dict.fromkeys(_LUCIDE_MISSING.findall(errors)):
        files, ok = _alias_lucide(files, name)
        if ok:
            notes.append(f"lucide-react has no '{name}' icon; used Circle in its place")
    more, extra = pre_build(files)
    return more, notes + extra
