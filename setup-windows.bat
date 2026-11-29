@echo off
REM Setup & Startup 1-klik untuk Windows (tidak terblokir PowerShell ExecutionPolicy)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-windows.ps1" %*
if errorlevel 1 (
  echo.
  echo [!] Setup gagal. Periksa pesan error di atas.
  pause
  exit /b 1
)
