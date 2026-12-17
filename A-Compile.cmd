@echo off
setlocal EnableDelayedExpansion

:: ============================================================================
:: CONFIGURATION
:: ============================================================================
set "TARGET_DIR=C:\Users\Gurdeep Singh\Desktop\MyScript2Website"
set "STAGE_DIR=C:\Users\Gurdeep Singh\Desktop\_MyCode_Stage"
set "REMOTE_URL=https://github.com/amritexp11-afk/MyCode.git"
set "BRANCH_NAME=main"
set "INTERVAL_SEC=2"

:: Set AUTO_PUSH=1 only if you want every loop to commit & force-push to main
:: Leave at 0 to sync locally and write _auto_update_status.txt while editing
set "AUTO_PUSH=1"

:: Set RUN_ONCE=1 if you just want to run the Git init/commit/push once and exit
set "RUN_ONCE=0"

set "STOP_FILE=%~dp0STOP_AUTO_UPDATE.txt"
set "PASTE_FILE=%TARGET_DIR%\_auto_update_status.txt"
:: ============================================================================

if not exist "%TARGET_DIR%" (
    echo [ERROR] Target directory not found: "%TARGET_DIR%"
    pause
    exit /b 1
)

if exist "%STOP_FILE%" del /f /q "%STOP_FILE%" >nul 2>&1
if not exist "%STAGE_DIR%" mkdir "%STAGE_DIR%" >nul 2>&1

echo ============================================================================
echo  MyCode Auto-Update & Git Script Started
echo  Folder   : "%TARGET_DIR%"
echo  Staging  : "%STAGE_DIR%"
echo  Branch   : %BRANCH_NAME%  ^|  AUTO_PUSH=%AUTO_PUSH%  ^|  RUN_ONCE=%RUN_ONCE%
echo  Stop via : Press Ctrl+C OR create "%STOP_FILE%"
echo ============================================================================
echo.

set /a RUN_COUNT=0

:LOOP_START
if exist "%STOP_FILE%" goto :STOP_LOOP

set /a RUN_COUNT+=1
set "TS=%DATE% %TIME%"

:: 1. Sync working directory to local staging folder
robocopy "%TARGET_DIR%" "%STAGE_DIR%" /E /MIR /XD ".git" "node_modules" "%STAGE_DIR%" /XF "_auto_update_status.txt" /NFL /NDL /NJH /NJS /NC /NS >nul
set "RC=%ERRORLEVEL%"

set "SYNC_STATUS=No file changes detected."
if %RC% GEQ 1 if %RC% LEQ 7 set "SYNC_STATUS=Changes detected and synced to staging."
if %RC% GEQ 8 set "SYNC_STATUS=Robocopy warning/error code %RC%."

:: 2. Git setup, .gitignore creation, commit, and optional force-push
set "GIT_STATUS=Skipped (AUTO_PUSH=0; local sync only)."
if "%AUTO_PUSH%"=="1" (
    call :RUN_GIT_FLOW
)

:: 3. Write status file for easy copy-paste into chat
(
    echo Run #!RUN_COUNT! ^| Time: !TS!
    echo Folder: "%TARGET_DIR%"
    echo Sync: !SYNC_STATUS!
    echo Git: !GIT_STATUS!
    echo --- Files in TARGET_DIR ---
    dir /b "%TARGET_DIR%"
) > "%PASTE_FILE%"

echo [!TS!] Run #!RUN_COUNT!: !SYNC_STATUS! ^| !GIT_STATUS!

if "%RUN_ONCE%"=="1" goto :DONE_ONCE

for /L %%S in (1,1,%INTERVAL_SEC%) do (
    if exist "%STOP_FILE%" goto :STOP_LOOP
    timeout /t 1 /nobreak >nul
)

goto :LOOP_START

:RUN_GIT_FLOW
pushd "%TARGET_DIR%" >nul 2>&1

(
    echo .venv/
    echo __pycache__/
    echo *.pyc
    echo build/
    echo dist/
    echo obj/
    echo bin/
    echo *.exe
    echo *.bak
    echo *.zip
    echo *.log
) > ".gitignore"

if not exist ".git" (
    git init -b "%BRANCH_NAME%" >nul 2>&1
)

git remote get-url origin >nul 2>&1
if errorlevel 1 (
    git remote add origin "%REMOTE_URL%" >nul 2>&1
) else (
    git remote set-url origin "%REMOTE_URL%" >nul 2>&1
)

git add . >nul 2>&1
git commit -m "Auto-update #%RUN_COUNT%: Clean MyScript2Website project (%TS%)" >nul 2>&1
git push -u origin "%BRANCH_NAME%" --force >nul 2>&1

if !ERRORLEVEL! EQU 0 (
    set "GIT_STATUS=Committed and force-pushed to %BRANCH_NAME%."
) else (
    set "GIT_STATUS=Git push failed (check Git auth/network or run interactively)."
)

popd >nul 2>&1
exit /b 0

:DONE_ONCE
echo.
echo [DONE] Single run completed. Snapshot saved to "%PASTE_FILE%".
pause
exit /b 0

:STOP_LOOP
if exist "%STOP_FILE%" del /f /q "%STOP_FILE%" >nul 2>&1
echo.
echo [STOPPED] Loop stopped cleanly after %RUN_COUNT% runs.
pause
exit /b 0