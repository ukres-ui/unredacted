@echo off
rem Startet den echten Mehrspieler-Server lokal (wie spaeter bei Cloudflare). Andere im selben WLAN
rem koennen nicht mitspielen, aber du kannst zwei Browserfenster oeffnen und gegeneinander testen.
title UNREDACTED Mehrspieler-Server (lokal)
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%PATH%"
if not exist node_modules call npm install
start "" /min cmd /c "timeout /t 12 /nobreak >nul & start "" http://localhost:8787/"
call npm run server
pause
