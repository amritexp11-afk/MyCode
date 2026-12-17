@echo off
setlocal
cd /d "%~dp0"
python StartMyScript2.py
if errorlevel 1 (
    echo Failed to start MyScript2. Make sure Python is installed and on PATH.
    pause
)
