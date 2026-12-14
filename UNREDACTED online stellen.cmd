@echo off
rem Stellt UNREDACTED kostenlos ins Internet (Cloudflare Workers + Durable Objects).
rem Beim ersten Mal oeffnet sich der Browser fuer die Cloudflare-Anmeldung (eigenes Konto noetig).
title UNREDACTED online stellen
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%PATH%"
if not exist node_modules call npm install
echo.
echo Schritt 1/2: Anmelden bei Cloudflare (nur beim ersten Mal noetig) ...
call npx wrangler whoami | find /i "You are logged in" >nul
if errorlevel 1 call npx wrangler login
echo.
echo Schritt 2/2: Spiel bauen und hochladen ...
call npm run deploy
echo.
echo Fertig. Der Link steht oben (endet auf .workers.dev). Den kannst du teilen.
pause
