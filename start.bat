@echo off
chcp 65001 >nul
title LUCKY GRAB - Local Vercel Development
cd /d "%~dp0"

echo.
echo   ============================================
echo      LUCKY GRAB  ^|  Start local Vercel app
echo   ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo   [X] Node.js is not installed.
  echo.
  echo   1^) Visit https://nodejs.org
  echo   2^) Download and install Node.js 24.x.
  echo   3^) Reopen this window and run start.bat again.
  echo.
  pause
  exit /b 1
)

if not exist node_modules (
  echo   Installing dependencies...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo   [X] Dependency installation failed.
    pause
    exit /b 1
  )
)

echo   Starting Vercel local development.  ^(Press Ctrl + C to stop^)
echo.
call npm run dev

echo.
echo   The local app has stopped.
pause
