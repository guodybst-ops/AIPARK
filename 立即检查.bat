@echo off
chcp 65001 >nul
node "%~dp0monitor.mjs" check
echo.
echo Monitoring results have been saved to AIPARK local storage.
pause
