@echo off
setlocal
cd /d "%~dp0"
title AI Command Office - Local Engine
where python >nul 2>nul || (echo Python 3.10+ not found. Install: winget install -e --id Python.Python.3.12 & pause & exit /b 1)
where ffmpeg >nul 2>nul || (echo FFmpeg not found. Install: winget install -e --id Gyan.FFmpeg  then reopen this window. & pause & exit /b 1)
if not exist .venv ( echo First run: creating environment... & python -m venv .venv || (pause & exit /b 1) )
where git >nul 2>nul && if exist "..\.git" ( echo Checking for updates... & git -C .. pull --ff-only )
call .venv\Scripts\activate.bat
fc /b requirements.txt .venv\.deps-ok >nul 2>nul
if errorlevel 1 (
  echo Installing updated dependencies...
  python -m pip install -q -r requirements.txt || (echo Dependency install failed & pause & exit /b 1)
  copy /y requirements.txt .venv\.deps-ok >nul || (echo Could not save installed requirements & pause & exit /b 1)
)
echo.
echo Optional: install Ollama from https://ollama.com and run "ollama pull llama3.2:3b" for local AI writing.
echo.
python run_engine.py
pause
