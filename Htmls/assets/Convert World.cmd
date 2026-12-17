@echo off
setlocal
set "CONVERTER=%~dp0convert_world.py"

if "%~1"=="" (
    where.exe py >nul 2>nul
    if not errorlevel 1 (
        py -3 "%CONVERTER%"
    ) else (
        python "%CONVERTER%"
    )
) else (
    where.exe py >nul 2>nul
    if not errorlevel 1 (
        py -3 "%CONVERTER%" %*
    ) else (
        python "%CONVERTER%" %*
    )
)

if errorlevel 1 (
    echo.
    echo Conversion failed. Review the error above.
    pause
    exit /b 1
)

echo.
pause
