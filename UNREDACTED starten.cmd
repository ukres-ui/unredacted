@echo off
rem Startet UNREDACTED: kleiner lokaler Server + Spielfenster auf der starken Grafikkarte.
rem Dieses Fenster offen lassen, solange gespielt wird.
title UNREDACTED
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%PATH%"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js wurde nicht gefunden. Bitte Node.js LTS installieren: https://nodejs.org
  pause
  exit /b 1
)
if not exist node_modules (
  echo Erster Start: Pakete werden geladen, das dauert einen Moment ...
  call npm install
)

rem Chrome oder Edge suchen. Eigenes Browser-Profil, damit der Schalter fuer die starke Grafikkarte greift.
set "BROWSER="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" set "BROWSER=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not defined BROWSER if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"

echo.
echo UNREDACTED startet. Das Spielfenster oeffnet sich gleich von selbst.
echo Zum Beenden das Spielfenster und danach dieses Fenster schliessen.
echo.
if defined BROWSER (
  start "" /min cmd /c "timeout /t 4 /nobreak >nul & start "" "%BROWSER%" --app=http://localhost:4317/ --user-data-dir="%LocalAppData%\Unredacted\Browser" --force_high_performance_gpu --start-fullscreen --no-first-run --no-default-browser-check --autoplay-policy=no-user-gesture-required"
) else (
  start "" /min cmd /c "timeout /t 4 /nobreak >nul & start "" http://localhost:4317/"
)
call npx vite --port 4317 --strictPort
pause
