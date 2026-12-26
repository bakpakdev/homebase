@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Homebase needs Node. Install it from the page that opens, then double-click this file again.
  start https://nodejs.org/en/download
  pause
  exit /b 1
)
node desktop\start.mjs
if errorlevel 1 pause
