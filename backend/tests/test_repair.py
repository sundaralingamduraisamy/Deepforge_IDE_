"""Deterministic repairs, including a replay of a real failed run (todo app from a small local model)."""
import pytest

from app.build import repair
from app.build.runner import build_project
from app.build.template import scaffold_files

TODO_FILES = {
    "src/lib/useDarkMode.ts": (
        "import { useEffect, useState } from 'react';\n"
        "export function useDarkMode() {\n"
        "  const [dark, setDark] = useState<boolean>(() => localStorage.getItem('dark') === '1');\n"
        "  useEffect(() => { localStorage.setItem('dark', dark ? '1' : '0'); }, [dark]);\n"
        "  return { dark, toggle: () => setDark((d) => !d) };\n"
        "}\n"
    ),
    "src/components/TodoHeader.tsx": (
        "import { Button, Moon } from 'lucide-react';\n"
        "import { useDarkMode } from '../../lib/useDarkMode';\n"
        "export default function TodoHeader() {\n"
        "  const { dark, toggle } = useDarkMode();\n"
        "  return <header className=\"card\"><h1>Todos</h1><Button onClick={toggle} /> {dark ? <Moon /> : null}</header>;\n"
        "}\n"
    ),
    "src/App.tsx": (
        "import TodoHeader from './components/TodoHeader';\n"
        "import './App.css';\n"
        "export default function App() { return <main><TodoHeader /></main>; }\n"
    ),
    "src/index.css": (
        "@import \"tailwindcss\";\n@tailwind base;\n@tailwind components;\n@tailwind utilities;\n"
        ".card { @apply bg-primary p-4 rounded-lg; }\n"
    ),
}


def test_fixes_wrong_relative_import():
    files, notes = repair.fix_relative_imports(TODO_FILES)
    assert "from '../lib/useDarkMode'" in files["src/components/TodoHeader.tsx"]
    assert "./App.css" not in files["src/App.tsx"]
    assert any("useDarkMode" in n for n in notes)


def test_ambiguous_import_left_alone():
    files = {"src/a/util.ts": "", "src/b/util.ts": "", "src/x/y.ts": "import { u } from './util';"}
    out, notes = repair.fix_relative_imports(files)
    assert out == files and not notes


def test_css_v3_directives_removed():
    files, _ = repair.normalize_css(TODO_FILES)
    assert "@tailwind" not in files["src/index.css"]
    assert files["src/index.css"].startswith('@import "tailwindcss";')


def test_error_driven_repairs():
    errs = ("src/components/TodoHeader.tsx(1,10): error TS2305: Module '\"lucide-react\"' has no exported member 'Button'.\n"
            "[@tailwindcss/vite] Cannot apply unknown utility class `bg-primary`")
    files, notes = repair.from_errors(TODO_FILES, errs)
    assert "Circle as Button" in files["src/components/TodoHeader.tsx"]
    assert "bg-primary" not in files["src/index.css"] and "@apply p-4 rounded-lg;" in files["src/index.css"]
    assert len(notes) >= 2


@pytest.mark.asyncio
async def test_replayed_failed_run_now_builds():
    """The exact mistakes from the failed run must end in a real, passing tsc + vite build."""
    from app.build.runner import ensure_template
    if not await ensure_template():
        pytest.skip("React toolchain not available")
    files = {**TODO_FILES, **scaffold_files("todo", "Todo")}
    files, _ = repair.pre_build(files)
    report = await build_project("0000aaaa-beef-0000-0000-000000000042", files)
    for _ in range(3):
        if report.ok:
            break
        files, _ = repair.from_errors(files, report.errors)
        report = await build_project("0000aaaa-beef-0000-0000-000000000042", files)
    assert report.ok, report.errors


def test_theme_entries_get_custom_property_names():
    css = '@import "tailwindcss";\n@theme { primary: #3b82f6; --font-x: Inter; radius: 12px; }\n'
    files, notes = repair.fix_theme_blocks({"src/index.css": css})
    out = files["src/index.css"]
    assert "--color-primary: #3b82f6;" in out and "--radius: 12px;" in out and "--font-x: Inter;" in out
    assert notes


@pytest.mark.asyncio
async def test_bad_theme_now_builds():
    from app.build.runner import ensure_template
    if not await ensure_template():
        pytest.skip("React toolchain not available")
    files = {**scaffold_files("t", "T"),
             "src/App.tsx": "export default function App() { return <div className=\"bg-primary p-4\">hi</div>; }\n",
             "src/index.css": '@import "tailwindcss";\n@theme { primary: #3b82f6; }\n'}
    files, _ = repair.pre_build(files)
    report = await build_project("0000aaaa-beef-0000-0000-000000000043", files)
    assert report.ok, report.errors


def test_reset_css_last_resort():
    files, notes = repair.reset_css({"src/index.css": "garbage {", "src/x.css": "y"}, "src/index.css: bad", "@import \"tailwindcss\";\n")
    assert files["src/index.css"].startswith("@import") and files["src/x.css"] == "y" and notes


def test_missing_names_get_imported():
    files = {
        "src/types.ts": "export interface Task { id: string; title: string }\n",
        "src/lib/storage.ts": "export function load(): Task[] { return []; }\n",
        "src/components/List.tsx": "export default function List() { return <Search />; }\n",
    }
    errs = ("src/lib/storage.ts(1,26): error TS2304: Cannot find name 'Task'.\n"
            "src/components/List.tsx(1,42): error TS2304: Cannot find name 'Search'.\n")
    out, notes = repair.add_missing_imports(files, errs)
    assert out["src/lib/storage.ts"].startswith("import type { Task } from '../types';")
    assert out["src/components/List.tsx"].startswith("import { Search } from 'lucide-react';")
    assert len(notes) == 2


def test_browser_router_becomes_hash_router():
    src = ("import { BrowserRouter, Routes, Route } from 'react-router-dom';\n"
           "export default function App() { return <BrowserRouter><Routes><Route path='/' element={<p/>} /></Routes></BrowserRouter>; }\n")
    out, notes = repair.use_hash_router({"src/App.tsx": src})
    assert "BrowserRouter" not in out["src/App.tsx"] and "HashRouter" in out["src/App.tsx"] and notes


def test_preview_runtime_injected():
    from app.api.routes import inject_preview_runtime
    html = inject_preview_runtime("<!doctype html><html><head><title>x</title></head><body></body></html>")
    assert html.index("deepforge-preview") < html.index("<title>")


def test_broken_images_get_placeholder_and_are_reported():
    from app.build.template import scaffold_files
    from app.api.routes import PREVIEW_RUNTIME
    main = scaffold_files("shop", "Shop")["src/main.tsx"]
    assert "HTMLImageElement" in main and "data:image/svg+xml" in main
    assert 'kind:"image"' in PREVIEW_RUNTIME and 't.tagName==="IMG"' in PREVIEW_RUNTIME
    # Projects built before the scaffold had a fallback rely on the one injected at serve time.
    assert "data:image/svg+xml" in PREVIEW_RUNTIME and "swap(t)" in PREVIEW_RUNTIME
