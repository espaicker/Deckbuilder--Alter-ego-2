@echo off
cd /d "%~dp0"
echo.
echo ===== Levar as cartas ao site publicado =====
echo.
node tools\canva\publicar.js %*
echo.
pause
