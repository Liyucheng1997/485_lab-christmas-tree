@echo off
rem Double-click to start the Christmas tree. The browser opens automatically.
cd /d "%~dp0"
if not exist node_modules (
  echo Installing dependencies, first run only...
  call npm install
)
call npm run dev -- --open
pause
