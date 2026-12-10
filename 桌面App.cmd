@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo   找不到 node，请先安装 Node.js 24 LTS：https://nodejs.org
  pause
  exit /b 1
)

if not exist "dist\index.html" (
  echo   正在构建前端……
  call npm run build || goto :fail
)

echo   正在启动桌面 App（Electron 窗口）……
call npm run desktop
goto :eof

:fail
echo   启动失败。
pause
