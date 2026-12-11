@echo off
rem Starts Camera Console and restarts it automatically if it ever stops.
cd /d "%~dp0"
title Camera Console
:loop
node server\index.js
echo Camera Console stopped. Restarting in 5 seconds...
timeout /t 5 /nobreak >nul
goto loop
