@echo off
REM Build installer Windows Sentry Bot.
REM Pembungkus tipis: menjalankan scripts\build.ps1 dengan ExecutionPolicy Bypass
REM agar tidak perlu mengubah setelan PowerShell sistem.

setlocal
cd /d "%~dp0.."

powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\build.ps1" %*
if errorlevel 1 (
    echo.
    echo [build] Gagal. Lihat pesan di atas.
    pause
    exit /b 1
)

echo.
echo [build] Selesai. Installer ada di:
echo   apps\desktop\src-tauri\target\x86_64-pc-windows-msvc\release\bundle\nsis\
pause
