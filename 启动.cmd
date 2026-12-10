@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   找不到 node。请先安装 Node.js 24 LTS：https://nodejs.org
  echo   安装后关掉这个窗口重新打开再试。
  echo.
  pause
  exit /b 1
)

if not exist "dist\index.html" (
  echo   前端还没构建，正在构建一次……
  call npm run build || goto :fail
)

echo.
echo   正在启动 Mask……浏览器会自动打开 http://localhost:3000
echo   关闭这个窗口或按 Ctrl+C 即可停止服务。
echo.
start "" cmd /c "timeout /t 3 >nul & start http://localhost:3000"
call npm start
goto :eof

:fail
echo.
echo   启动失败，请把上面的报错发我。
pause
