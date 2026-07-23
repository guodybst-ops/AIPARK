@echo off
chcp 65001 >nul
if "%~1"=="" (
  echo 请把导出的 JSON 文件或目录拖到这个文件上。
  pause
  exit /b 1
)
node "%~dp0import_articles.mjs" "%~1"
pause
