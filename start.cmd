@echo off
chcp 65001 >nul
cd /d "%~dp0web-test-agent"
if not exist node_modules (
  echo Chua cai dat. Trong thu muc web-test-agent, chay: npm ci
  pause
  exit /b 1
)
call npm start -- %*
if errorlevel 1 pause
