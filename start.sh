#!/usr/bin/env bash
# DeepForge – start backend and frontend (macOS/Linux)
set -e
cd "$(dirname "$0")"
if [ ! -d backend/.venv ]; then
  python3 -m venv backend/.venv
  backend/.venv/bin/pip install -r backend/requirements.txt
fi
[ -f backend/.env ] || cp backend/.env.example backend/.env
[ -d frontend/node_modules ] || (cd frontend && npm install)
(cd backend && .venv/bin/python run.py) &
(cd frontend && npm run dev) &
wait
