# DeepForge 2.0: Adaptive Multi-Agent, Multi-Model Software Engineering Studio

DeepForge turns a plain-English description into a **working, build-verified web application**.
A team of AI agents first **chooses the best model for every job** from all the providers you
have access to (commercial APIs and open-source models), then plans, writes, compiles and
automatically repairs the project until it builds **without errors**, and shows it in a live preview.

> Final-year B.Tech project. React 19, Three.js, FastAPI, LangGraph.

---

## Highlights

| Feature | What it does |
|---|---|
| **Model Scout (runs first)** | Discovers every model your keys unlock (Groq, OpenAI, Anthropic, Google Gemini, OpenRouter, local Ollama), scores each for 5 agent roles, **live-pings** the top candidates and assigns a primary + fallback chain per role. A provider that is out of credit is skipped automatically. |
| **Build-verified output** | Every generated project is type-checked with `tsc` and compiled with `vite build`. Deterministic repairs fix common mistakes first, then a **Build Fixer** agent repairs the rest and the project is rebuilt, up to 3 times. |
| **Multi-turn editing** | Ask for changes ("add dark mode"). The Editor agent patches the existing files and the project is rebuilt and re-verified. |
| **Live 3D agent graph** | Scout, Architect, Coder, Builder, Fixer and Preview as 3D nodes. The active agent spins up and data packets flow along the links into it. |
| **Live code + preview** | Code streams in character by character as the model writes it, next to the live preview of the app. |
| **Self-building 3D structure** | Files drop into a 3D tree as they are written. Files named in build errors pulse red until fixed. Click a file to open it. |
| **3D device preview** | The generated app runs inside laptop, tablet and phone frames that tilt with the cursor. |
| **Command palette** | Ctrl+K to jump to any page, file or project, rebuild, switch model strategy or stop a run. |
| **Cinematic navigation** | One 3D scene behind every page; the camera flies to a new station on each page change. |
| **Telemetry** | Cockpit gauges for tokens per second, latency, tokens, estimated cost and build health, plus a Telemetry page backed by SQLite. |
| **Reliable previews** | Storage shim for the sandboxed preview, runtime error reporting with one-click auto-fix, and placeholders for dead image links. |
| **Secure by default** | Localhost-only, optional access token, strict CORS, path-traversal-safe file writes, sandboxed preview iframe, API keys never returned to the browser. |

---

## Architecture

```mermaid
flowchart LR
  UI["DeepForge Studio<br/>React 19 + R3F + Tailwind 4"] -- "WebSocket /ws (live events)" --> API["FastAPI"]
  UI -- "REST /api" --> API
  API --> G["LangGraph pipeline"]
  G --> S["Model Scout"]
  S -->|discover + ping| P[("Groq · OpenAI · Anthropic<br/>Gemini · OpenRouter · Ollama")]
  G --> B["Build runner<br/>tsc + vite build"]
  B --> W[("Workspaces<br/>shared node_modules")]
  API --> DB[("SQLite<br/>projects · metrics · builds")]
  UI -- "/preview/{id}" --> W
```

### Agent pipeline (LangGraph)

```mermaid
flowchart LR
  A[Model Scout] --> B[Classifier]
  B -->|frontend / fullstack / backend| C[Architect] --> D[Code Generator] --> E[Build]
  B -->|edit| F[Editor] --> E
  B -->|chat| H[Assistant]
  E -->|errors & attempts < 3| X[Build Fixer] --> E
  E -->|passing| P[Preview]
```

### How the Model Scout chooses

1. **Discover**: calls each provider's model-listing API with your key (`/models`, `/api/tags` for Ollama).
2. **Profile**: matches each model ID to a capability family (`app/llm/catalog.py`): coding, reasoning, speed, context, cost tier, open-source flag.
3. **Score**: for each role *r* and model *m*

   `score(m, r) = 10 × Σ wᵣ,ₖ · featureₖ(m)` with features {coding, reasoning, speed, context, cost-saving}

   Weights depend on the role (the Code Generator weights coding at 0.6, the Classifier weights speed at 0.45),
   the chosen **strategy** (Balanced, Quality, Speed or Free/OSS) and the estimated **request complexity**.
4. **Verify**: the top-3 per role get a tiny live request. Dead keys or models are dropped, and the measured latency
   replaces the catalogue's speed estimate.
5. **Decide**: highest verified score is primary. Fallbacks prefer a *different provider*, so one outage can't stop a run.

---

## Getting started (Windows)

**Requirements:** Python 3.11+ (3.13 recommended) and Node.js 20+ (22 LTS recommended).

```bat
start.bat
```

That's it. On first run it creates the Python venv, installs packages, copies `backend/.env.example`
to `backend/.env`, starts the API (port 8000) and the Studio (port 5173), and opens your browser.

Then open **Settings** and paste at least one key. A free **Groq** key is enough to start. More keys
give the Model Scout more models to choose from.

<details><summary>Manual setup / macOS / Linux</summary>

```bash
# backend
cd backend
python -m venv .venv
.venv\Scripts\activate         # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
copy .env.example .env         # macOS/Linux: cp .env.example .env
python run.py

# frontend (second terminal)
cd frontend
npm install
npm run dev                    # http://localhost:5173
```
Or run `./start.sh` on macOS/Linux.
</details>

The first build installs a shared React toolchain into `backend/.data/react-template` (about 15 s, once).
After that, each generated project builds in a few seconds.

---

## Project structure

```
Deepforge_IDE_/
├── backend/
│   ├── app/
│   │   ├── main.py              FastAPI app, CORS, lifespan
│   │   ├── config.py            settings from env / .env
│   │   ├── api/
│   │   │   ├── routes.py        REST: providers, models, scout, projects, metrics, preview
│   │   │   ├── ws.py            WebSocket session (run / cancel, live events)
│   │   │   └── security.py      optional bearer-token auth
│   │   ├── agents/
│   │   │   ├── pipeline.py      LangGraph graph + all agent nodes
│   │   │   └── prompts.py       system prompts per agent
│   │   ├── llm/
│   │   │   ├── catalog.py       model capability families
│   │   │   ├── providers.py     discovery + LangChain chat models (6 providers)
│   │   │   ├── scout.py         Model Scout: score, verify, select
│   │   │   └── invoke.py        role execution with fallback chain + metrics
│   │   ├── build/
│   │   │   ├── repair.py        deterministic repairs before and after each build
│   │   │   ├── files.py         safe paths, <file> block parser
│   │   │   ├── template.py      React/Vite/Tailwind template for generated apps
│   │   │   └── runner.py        tsc / vite / py_compile / node --check
│   │   └── store/
│   │       ├── db.py            SQLite: projects, llm_calls, builds
│   │       └── secrets.py       local API-key store
│   ├── tests/                   pytest: units + full pipeline with real builds
│   ├── requirements.txt
│   ├── .env.example
│   └── run.py
├── frontend/
│   └── src/
│       ├── three/               3D scenes: agent graph, file structure, forge floor, model map, page backdrop
│       ├── pages/               Studio, Model Arena, Projects, Telemetry, Settings
│       ├── components/          workbench, live code, device stage, command palette, telemetry HUD, UI kit
│       ├── store/studio.ts      Zustand store + WebSocket client
│       └── lib/                 API client, types, helpers
├── start.bat / start.sh
└── .github/workflows/ci.yml
```

---

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | status, version, build-toolchain state |
| GET | `/api/providers` | providers with masked key and source |
| PUT | `/api/providers/{p}` | save or remove a key, then test it |
| POST | `/api/providers/{p}/test` | list models the key can use |
| GET | `/api/models?refresh=` | all discovered models with profiles and role scores |
| POST | `/api/scout` | run the Model Scout for a prompt without building |
| GET | `/api/projects` · `/api/projects/{id}` | history and full project |
| GET | `/api/projects/{id}/download` | ZIP of the generated project |
| DELETE | `/api/projects/{id}` | delete project and workspace |
| GET | `/api/metrics` | aggregated telemetry |
| GET | `/preview/{id}/…` | built app (served to the sandboxed iframe) |
| WS | `/ws` | `{"type":"run","prompt","strategy","project_id"}` → stage, selection, llm, progress, plan, files, build, preview, chat, complete, error |

With `DEBUG=true` the interactive docs are at http://localhost:8000/docs.

---

## Tests

```bash
cd backend
pip install pytest pytest-asyncio
python -m pytest -q
```

The pipeline test uses scripted models (no API keys needed). It deliberately generates code with a
TypeScript error and checks that the real `tsc` fails, the Build Fixer repairs it, and `vite build` then
succeeds. It also tests the edit flow, path-traversal protection, JSON extraction and Model Scout
ranking, fallback and free-only filtering.

Frontend: `cd frontend && npm run lint && npm run build`.

---

## Security notes

- The API listens on `127.0.0.1` only. Set `HOST=0.0.0.0` *and* `ACCESS_TOKEN` to share it on a network.
- Generated file paths are normalised and rejected if absolute, containing `..`, or targeting
  `node_modules` / `.git`.
- The preview runs in an iframe **without** `allow-same-origin`, so generated code cannot read Studio storage.
- Keys live in `backend/.data/secrets.json` or `backend/.env` (both git-ignored) and are only ever shown masked.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| "No usable models found" | Add a key in Settings (Groq is free) or start Ollama. |
| Sidebar says "Node.js 20+ is required" | Install Node.js from nodejs.org and restart the backend. Without Node, projects are still generated and statically checked, but not compiled or previewed. |
| Build keeps failing | Pick the **Quality** strategy so stronger models are chosen, or ask "fix the build errors". |
| Frontend shows "Backend offline" | Start the backend (`python run.py` in `backend/`). |

---

## What changed from v1 (DeepAgent-8)

- Fixed retired Groq model IDs (`llama3-*`, `llama-3.3-70b-versatile`). Models are now discovered live instead of hard-coded.
- The user's provider, key and model choices are now respected. Model selection runs first, across all providers.
- Real build verification and an auto-fix loop replace the old in-browser Babel preview.
- The edit flow works: sessions persist in SQLite and the WebSocket is reused.
- Security: removed the export endpoint's path traversal and token-in-`.env` writes, closed CORS, added an optional token and a sandboxed preview.
- New UI: no more fake demo data. Every number on screen comes from the backend.
