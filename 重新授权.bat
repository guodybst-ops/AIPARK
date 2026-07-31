@echo off
chcp 65001 >nul
echo The official tool will open in your browser.
start "" "https://down.mptext.top/"
echo.
echo 1. Sign in by scanning the QR code, then return here and press any key.
echo 2. The API page will open. Copy X-Auth-Key and paste it when prompted.
pause
start "" "https://down.mptext.top/dashboard/api"
node "%~dp0monitor.mjs" reauth
pause
