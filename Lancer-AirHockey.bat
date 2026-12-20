@echo off
title Neon Air Hockey LAN - Serveur (Port 4040)
cd /d "%~dp0"

echo Demarrage du serveur Neon Air Hockey LAN...
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:4040/admin"
node server.js

if %errorlevel% neq 0 (
  echo.
  echo [ERREUR] Le serveur s'est arrete avec le code %errorlevel%.
  pause
)
