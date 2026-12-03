@echo off
cd /d "%~dp0"
start "" http://127.0.0.1:31110
npm run admin
pause
