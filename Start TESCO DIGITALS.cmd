@echo off
title TESCO DIGITALS AI AGENTS
cd /d "%~dp0"
rem Already running: just open the dashboard.
curl -s -f -o nul --max-time 3 http://localhost:4500/api/health && (start "" http://localhost:4500 & exit /b 0)
if not exist node_modules call npm run setup
start "" /min cmd /c "timeout /t 6 /nobreak >nul & start http://localhost:4500"
call npm start
pause
