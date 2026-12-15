@echo off
title DeepForge
cd /d "%~dp0"
echo ================================================
echo   DeepForge - starting backend and frontend
echo ================================================

where node >nul 2>nul || echo [warn] Node.js not found - install Node 20+ from https://nodejs.org

if not exist backend\.venv (
  echo [setup] Creating Python virtual environment...
  py -3 -m venv backend\.venv 2>nul || python -m venv backend\.venv
)
echo [setup] Checking Python packages...
backend\.venv\Scripts\python -m pip install -q --disable-pip-version-check -r backend\requirements.txt
if not exist backend\.env copy backend\.env.example backend\.env >nul

echo [setup] Checking frontend packages...
pushd frontend
call npm install --no-audit --no-fund --loglevel=error
popd

start "DeepForge API" cmd /k "cd /d "%~dp0backend" && .venv\Scripts\python run.py"
start "DeepForge Studio" cmd /k "cd /d "%~dp0frontend" && npm run dev"
timeout /t 6 >nul
start http://localhost:5173
