@echo off
chcp 65001 >nul
node "%~dp0monitor.mjs" check
echo.
echo 结果已写入“监测状态.md”和 Obsidian 收件箱。
pause
