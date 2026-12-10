@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
if /i "%~1"=="--updated" goto prepare
if exist "..\Start-Office.cmd" (
    call "..\Start-Office.cmd"
    exit /b
)
echo Open Start-Office.cmd from the Workos checkout to prepare the engine.
pause
exit /b 1

:prepare
echo [2/3] Checking engine dependencies ...
set "PATH=%LOCALAPPDATA%\Microsoft\WinGet\Links;%PATH%"
where.exe ffmpeg.exe >nul 2>nul || goto ffmpeg_missing
where.exe ffprobe.exe >nul 2>nul || goto ffmpeg_missing

if exist ".venv\Scripts\python.exe" goto dependencies
where.exe py.exe >nul 2>nul || goto system_python
py -3 -c "import sys; sys.exit(sys.version_info < (3, 10))" >nul 2>nul || goto system_python
py -3 -m venv .venv
if errorlevel 1 exit /b 1
goto dependencies

:system_python
where.exe python.exe >nul 2>nul || goto python_missing
python -c "import sys; sys.exit(sys.version_info < (3, 10))" >nul 2>nul || goto python_missing
python -m venv .venv
if errorlevel 1 exit /b 1

:dependencies
fc /b requirements.txt .venv\.deps-ok >nul 2>nul
if errorlevel 1 (
    echo Installing or updating Python packages ...
    ".venv\Scripts\python.exe" -m pip install -r requirements.txt || exit /b 1
    copy /y requirements.txt .venv\.deps-ok >nul || exit /b 1
)

echo [3/3] Starting Ollama and AI Command Office ...
".venv\Scripts\python.exe" -u start_office.py
exit /b

:ffmpeg_missing
echo FFmpeg and FFprobe are required. Install FFmpeg once and reopen this launcher.
exit /b 1

:python_missing
echo Python 3.10 or newer is required. Install it once and reopen this launcher.
exit /b 1
