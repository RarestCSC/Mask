@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

if not exist ".server.pid" (
  echo   没有记录到后台服务（可能是用 启动.cmd 前台跑的，直接关那个窗口即可）。
  goto :checkport
)

set /p PID=<.server.pid
echo   正在停止后台服务 PID=%PID% ……
taskkill /PID %PID% /T /F >nul 2>nul
del /q ".server.pid" >nul 2>nul

:checkport
timeout /t 1 >nul
netstat -ano | findstr ":3000" | findstr "LISTENING" >nul
if errorlevel 1 (
  echo   端口 3000 已释放，服务已停止。
) else (
  echo   端口 3000 仍被占用。可能是 启动.cmd 的窗口还开着，或者别的程序占了。
)
pause
