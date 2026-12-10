@echo off
chcp 65001 >nul
setlocal

rem 需要管理员权限：自动 UAC 提权重开自己
net session >nul 2>&1
if errorlevel 1 (
  echo   正在请求管理员权限……
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

echo.
echo   正在为 Mask 放行局域网访问（仅限本网段，不对公网开放）
echo.

netsh advfirewall firewall delete rule name="Mask 本地服务 TCP 3000" >nul 2>nul
netsh advfirewall firewall delete rule name="Mask 本地服务 TCP 3443" >nul 2>nul

netsh advfirewall firewall add rule name="Mask 本地服务 TCP 3000" dir=in action=allow protocol=TCP localport=3000 remoteip=localsubnet profile=any >nul
if errorlevel 1 (echo   [失败] 3000 端口规则添加失败) else (echo   [成功] 已放行 TCP 3000)

netsh advfirewall firewall add rule name="Mask 本地服务 TCP 3443" dir=in action=allow protocol=TCP localport=3443 remoteip=localsubnet profile=any >nul
if errorlevel 1 (echo   [失败] 3443 端口规则添加失败) else (echo   [成功] 已放行 TCP 3443 ^(语音/通话用的 HTTPS^) )

echo.
echo   --- 当前规则 ---
netsh advfirewall firewall show rule name="Mask 本地服务 TCP 3000" | findstr /C:"规则名称" /C:"Rule Name" /C:"已启用" /C:"Enabled" /C:"方向" /C:"Direction" /C:"操作" /C:"Action" /C:"协议" /C:"Protocol" /C:"本地端口" /C:"LocalPort" /C:"配置文件" /C:"Profiles" /C:"远程 IP" /C:"RemoteIP"
echo.
echo   完成。现在用手机重新打开配对链接即可（不需要重启服务）。
echo   要撤销：netsh advfirewall firewall delete rule name="Mask 本地服务 TCP 3000"
echo.
pause
