"""
The React project template every generated frontend is built on.

Dependencies are installed ONCE into `<DATA_DIR>/react-template/node_modules`.
Each generated project is written to `<DATA_DIR>/react-template/workspaces/<id>/`,
so Node's module resolution walks up and reuses the shared install — builds take
seconds instead of a full `npm install` per project.
"""

from __future__ import annotations

import hashlib
import json

# Libraries generated apps may import. The prompts list exactly these.
DEPENDENCIES = {
    "react": "^19.3.1",
    "react-dom": "^19.3.1",
    "react-router-dom": "^7.18.7",
    "lucide-react": "^1.91.0",
    "motion": "^15.0.2",
    "recharts": "^3.11.3",
    "clsx": "^2.1.1",
}

DEV_DEPENDENCIES = {
    "vite": "^8.4.2",
    "@vitejs/plugin-react": "^6.3.1",
    "typescript": "~6.0.3",
    "@types/react": "^19.3.3",
    "@types/react-dom": "^19.3.0",
    "tailwindcss": "^4.3.5",
    "@tailwindcss/vite": "^4.3.5",
}

ALLOWED_IMPORTS_TEXT = (
    "react, react-dom, react-router-dom (v7), lucide-react (icons), motion "
    "(import { motion, AnimatePresence } from 'motion/react'), recharts, clsx, "
    "and Tailwind CSS v4 utility classes"
)


def template_package_json(name: str = "deepforge-template") -> dict:
    return {
        "name": name,
        "private": True,
        "version": "1.0.0",
        "type": "module",
        "scripts": {"dev": "vite", "build": "tsc -p tsconfig.json --noEmit && vite build", "preview": "vite preview"},
        "dependencies": DEPENDENCIES,
        "devDependencies": DEV_DEPENDENCIES,
    }


def template_hash() -> str:
    return hashlib.sha256(json.dumps(template_package_json(), sort_keys=True).encode()).hexdigest()[:16]


# Files the platform owns. The model may not replace these (keeps builds predictable).
def scaffold_files(project_name: str, title: str) -> dict[str, str]:
    safe_title = title.replace("<", "").replace(">", "")[:80] or project_name
    return {
        "package.json": json.dumps(template_package_json(project_name), indent=2) + "\n",
        "index.html": f"""<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>{safe_title}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
""",
        "vite.config.ts": """import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  server: { port: 5174 },
});
""",
        "tsconfig.json": json.dumps({
            "compilerOptions": {
                "target": "ES2022",
                "lib": ["ES2022", "DOM", "DOM.Iterable"],
                "module": "ESNext",
                "moduleResolution": "bundler",
                "jsx": "react-jsx",
                "strict": True,
                "noEmit": True,
                "skipLibCheck": True,
                "isolatedModules": True,
                "allowImportingTsExtensions": True,
                "resolveJsonModule": True,
                "noUnusedLocals": False,
                "noUnusedParameters": False,
                "types": ["vite/client"],
            },
            "include": ["src"],
        }, indent=2) + "\n",
        "src/main.tsx": """import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

// A dead image URL never shows a broken icon: it is swapped for a labelled placeholder.
function placeholder(label: string): string {
  let h = 0;
  for (const ch of label) h = (h * 31 + ch.charCodeAt(0)) % 360;
  const text = label.replace(/[<>&"']/g, '').slice(0, 40);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h},55%,42%)"/>` +
    `<stop offset="1" stop-color="hsl(${(h + 50) % 360},60%,22%)"/></linearGradient></defs>` +
    `<rect width="800" height="600" fill="url(#g)"/>` +
    `<text x="400" y="310" font-family="system-ui,sans-serif" font-size="40" font-weight="600" fill="rgba(255,255,255,.9)" text-anchor="middle">${text}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img instanceof HTMLImageElement && !img.dataset.fallback) {
    img.dataset.fallback = '1';
    img.src = placeholder(img.alt || 'Image');
  }
}, true);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
""",
    }


DEFAULT_INDEX_CSS = """@import "tailwindcss";

html, body, #root { height: 100%; }
body { margin: 0; font-family: Inter, ui-sans-serif, system-ui, sans-serif; }
"""

PROTECTED_FILES = {"package.json", "index.html", "vite.config.ts", "tsconfig.json", "src/main.tsx"}
