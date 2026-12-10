@echo off
rem One-time setup: replaces the ZIP download with a git clone. After this, Start-Engine.bat auto-updates on every launch.
where git >nul 2>nul || (echo Install Git first: winget install -e --id Git.Git  then reopen this window. & pause & exit /b 1)
cd /d "%USERPROFILE%"
if exist Workos\.git ( echo Already cloned at %USERPROFILE%\Workos & pause & exit /b 0 )
git clone -b claude/relaxed-thompson-tgppx5 https://github.com/Hfzdnshah/Workos.git Workos || (echo Clone failed & pause & exit /b 1)
echo.
echo Done. From now on run: %USERPROFILE%\Workos\local-engine\Start-Engine.bat
pause
