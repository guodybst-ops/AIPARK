@echo off
start "Wechat Monitor Bridge" /min node "%~dp0dashboard-bridge.mjs"
echo Data fetch service started. Keep this window open while using the dashboard.
pause
