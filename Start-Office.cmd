@echo off
setlocal DisableDelayedExpansion
title AI Command Office - One-click launcher

set "OFFICE_BRANCH=claude/relaxed-thompson-tgppx5"
set "OFFICE_REMOTE=https://github.com/Hfzdnshah/Workos.git"
set "OFFICE_GIT="
if exist "%LOCALAPPDATA%\Programs\Git\cmd\git.exe" set "OFFICE_GIT=%LOCALAPPDATA%\Programs\Git\cmd\git.exe"
if not defined OFFICE_GIT if exist "%ProgramFiles%\Git\cmd\git.exe" set "OFFICE_GIT=%ProgramFiles%\Git\cmd\git.exe"
if not defined OFFICE_GIT for /f "delims=" %%G in ('where.exe $PATH:git.exe 2^>nul') do if not defined OFFICE_GIT set "OFFICE_GIT=%%G"
if not defined OFFICE_GIT if exist "%LOCALAPPDATA%\AICommandOffice\MinGit\cmd\git.exe" set "OFFICE_GIT=%LOCALAPPDATA%\AICommandOffice\MinGit\cmd\git.exe"
if not defined OFFICE_GIT call :install_git
if not defined OFFICE_GIT (
    echo Git for Windows is required for automatic updates.
    echo Install it from https://git-scm.com/download/win and double-click this file again.
    goto failed
)
for %%G in ("%OFFICE_GIT%") do set "PATH=%%~dpG;%PATH%"

set "OFFICE_BUNDLE=%~dp0Workos.bundle"
if exist "%OFFICE_BUNDLE%" goto packaged
set "OFFICE_BUNDLE="

rem Reuse a compatible checkout, leaving older or unrelated folders alone.
set "OFFICE_REPO=%~dp0."
call :check_checkout
if not errorlevel 1 goto update
set "OFFICE_REPO=%USERPROFILE%\Workos"
call :check_checkout
if not errorlevel 1 goto update
if not exist "%OFFICE_REPO%" goto clone
set "OFFICE_REPO=%USERPROFILE%\Workos-Office"
call :check_checkout
if not errorlevel 1 goto update
if not exist "%OFFICE_REPO%" goto clone
set "OFFICE_POOL=%LOCALAPPDATA%\AICommandOffice\checkouts"
goto managed

:packaged
if exist "%~dp0Install-Caveman-for-Codex.cmd" call "%~dp0Install-Caveman-for-Codex.cmd" --quiet
set "OFFICE_POOL=%~dp0."

:managed
if exist "%OFFICE_POOL%\" goto checkout_pool_ready
mkdir "%OFFICE_POOL%" || goto failed

:checkout_pool_ready
set "OFFICE_INDEX=0"

:choose_checkout
set "OFFICE_REPO=%OFFICE_POOL%\Workos"
if not "%OFFICE_INDEX%"=="0" set "OFFICE_REPO=%OFFICE_POOL%\Workos-%OFFICE_INDEX%"
call :check_checkout
if not errorlevel 1 goto update
if not exist "%OFFICE_REPO%" goto clone
set /a OFFICE_INDEX+=1 >nul
if %OFFICE_INDEX% LSS 100 goto choose_checkout
echo No free Workos folder found under "%OFFICE_POOL%".
goto failed

:clone
echo [1/3] Setting up "%OFFICE_REPO%" ...
if not defined OFFICE_BUNDLE goto clone_online
"%OFFICE_GIT%" clone --branch "%OFFICE_BRANCH%" --single-branch "%OFFICE_BUNDLE%" "%OFFICE_REPO%"
if errorlevel 1 goto update_failed
"%OFFICE_GIT%" -C "%OFFICE_REPO%" remote set-url origin "%OFFICE_REMOTE%"
if errorlevel 1 goto update_failed
goto update

:clone_online
"%OFFICE_GIT%" clone --branch "%OFFICE_BRANCH%" --single-branch "%OFFICE_REMOTE%" "%OFFICE_REPO%"
if errorlevel 1 goto update_failed
goto launch

:update
echo [1/3] Updating "%OFFICE_REPO%" ...
"%OFFICE_GIT%" -C "%OFFICE_REPO%" pull --ff-only origin "%OFFICE_BRANCH%"
if errorlevel 1 goto update_failed

:launch
if not exist "%OFFICE_REPO%\local-engine\Start-Engine.bat" (
    echo The Local Engine launcher is missing from this checkout.
    goto failed
)
"%OFFICE_GIT%" -C "%OFFICE_REPO%" log -1 --format="Workos build %%h"
call "%OFFICE_REPO%\local-engine\Start-Engine.bat" --updated
if errorlevel 1 goto failed
exit /b 0

:install_git
where.exe curl.exe >nul 2>nul || exit /b 1
where.exe tar.exe >nul 2>nul || exit /b 1
where.exe certutil.exe >nul 2>nul || exit /b 1
set "OFFICE_CPU=%PROCESSOR_ARCHITECTURE%"
if defined PROCESSOR_ARCHITEW6432 set "OFFICE_CPU=%PROCESSOR_ARCHITEW6432%"
set "OFFICE_GIT_ASSET=64-bit"
set "OFFICE_GIT_SHA=e9a9cad9be796c049d2bf709aadb728d85615011675b8e0c67548bda66f30d28"
if /i "%OFFICE_CPU%"=="ARM64" (
    set "OFFICE_GIT_ASSET=arm64"
    set "OFFICE_GIT_SHA=84ae1d8b39131a6ad363004a3681cc9fa7490ce8eb82bc4f956fa047a2701caf"
)
if /i "%OFFICE_CPU%"=="x86" (
    set "OFFICE_GIT_ASSET=32-bit"
    set "OFFICE_GIT_SHA=b6bd0d1622437f11bb9183b9eea50ef0b1d5f172bc2f4b645f774473b51b0036"
)
set "OFFICE_TOOLS=%LOCALAPPDATA%\AICommandOffice"
set "OFFICE_STAGING=%OFFICE_TOOLS%\MinGit-install-%RANDOM%-%RANDOM%"
if exist "%OFFICE_TOOLS%\MinGit" exit /b 1
mkdir "%OFFICE_STAGING%" 2>nul || exit /b 1
echo Downloading portable Git for Windows on this first run ...
curl.exe -fL --retry 2 --connect-timeout 15 -o "%OFFICE_STAGING%\mingit.zip" "https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.2/MinGit-2.56.1.2-%OFFICE_GIT_ASSET%.zip"
if errorlevel 1 goto git_install_failed
rem Check the SHA-256 published with the official release before extracting.
certutil.exe -hashfile "%OFFICE_STAGING%\mingit.zip" SHA256 | "%SystemRoot%\System32\findstr.exe" /i /l /x /c:"%OFFICE_GIT_SHA%" >nul
if errorlevel 1 (
    echo Portable Git checksum verification failed.
    goto git_install_failed
)
mkdir "%OFFICE_STAGING%\runtime" || goto git_install_failed
tar.exe -xf "%OFFICE_STAGING%\mingit.zip" -C "%OFFICE_STAGING%\runtime" || goto git_install_failed
if not exist "%OFFICE_STAGING%\runtime\cmd\git.exe" goto git_install_failed
if exist "%OFFICE_TOOLS%\MinGit" goto git_install_failed
move "%OFFICE_STAGING%\runtime" "%OFFICE_TOOLS%\MinGit" >nul || goto git_install_failed
rmdir /s /q "%OFFICE_STAGING%"
set "OFFICE_GIT=%OFFICE_TOOLS%\MinGit\cmd\git.exe"
exit /b 0

:git_install_failed
rmdir /s /q "%OFFICE_STAGING%"
exit /b 1

:check_checkout
if not exist "%OFFICE_REPO%\.git" exit /b 1
set "OFFICE_CHECK=%TEMP%\Workos-check-%RANDOM%-%RANDOM%.txt"
rem Capture the ref and remote without a CMD pipeline or interpolation as shell code.
"%OFFICE_GIT%" -C "%OFFICE_REPO%" symbolic-ref --quiet HEAD >"%OFFICE_CHECK%" 2>nul
if errorlevel 1 goto checkout_mismatch
"%SystemRoot%\System32\findstr.exe" /i /l /x /c:"refs/heads/%OFFICE_BRANCH%" "%OFFICE_CHECK%" >nul
if errorlevel 1 goto checkout_mismatch
"%OFFICE_GIT%" -C "%OFFICE_REPO%" config --get remote.origin.url >"%OFFICE_CHECK%" 2>nul
if errorlevel 1 goto checkout_mismatch
"%SystemRoot%\System32\findstr.exe" /i /l /x /c:"%OFFICE_REMOTE%" /c:"https://github.com/Hfzdnshah/Workos" /c:"git@github.com:Hfzdnshah/Workos.git" "%OFFICE_CHECK%" >nul
if errorlevel 1 goto checkout_mismatch
del "%OFFICE_CHECK%" >nul 2>nul
exit /b 0

:checkout_mismatch
del "%OFFICE_CHECK%" >nul 2>nul
exit /b 1

:update_failed
echo.
echo Git update failed. Check the Git message above. Local files have been preserved.
:failed
echo.
pause
exit /b 1
