@echo off
setlocal
cd /d "%~dp0"
title Magic Defense MVP - Local Server
set "PORT=8080"

set "SRV="
where py >nul 2>nul && set "SRV=py"
if not defined SRV (
  where python >nul 2>nul && set "SRV=python"
)
if not defined SRV (
  where node >nul 2>nul && set "SRV=node"
)

if not defined SRV (
  echo [Magic Defense] Python or Node.js was not found.
  echo Please install Python 3 or Node.js, then run start.bat again.
  echo.
  pause
  exit /b 1
)

echo [Magic Defense] Starting local server at http://127.0.0.1:%PORT%/
echo [Magic Defense] Press Ctrl+C in this window to stop the server.
echo [Magic Defense] If the page is blank, press Ctrl+F5 in the browser to force refresh.
echo.

rem Open the browser after a short delay (server sends no-store headers -> no stale cache)
start "" /min cmd /c "ping -n 2 127.0.0.1 >nul & start http://127.0.0.1:%PORT%/"

if "%SRV%"=="py" (
  py serve.py %PORT%
) else if "%SRV%"=="python" (
  python serve.py %PORT%
) else (
  npx --yes http-server -p %PORT% -c-1 .
)

endlocal
