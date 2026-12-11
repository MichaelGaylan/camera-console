@echo off
rem Start menu -> Reset console password. Runs as administrator (the shortcut asks).
rem Stops the console, removes the password (cameras and settings stay), starts it again.
"%~dp0service.exe" stop >nul 2>&1
"%~dp0..\runtime\node.exe" "%~dp0..\app\server\reset-password.js" "%~dp0..\data"
"%~dp0service.exe" start >nul 2>&1
echo.
echo Open the console now: it will ask you to choose a new password.
timeout /t 8
