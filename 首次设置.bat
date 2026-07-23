@echo off
echo Opening the public tool in your browser.
start "" "https://down.mptext.top/"
echo.
echo 1. Sign in with a public account or service account.
echo 2. Open the API page and copy X-Auth-Key.
echo 3. Return here and press any key to continue.
pause
start "" "https://down.mptext.top/dashboard/api"
node "%~dp0monitor.mjs" setup
pause
