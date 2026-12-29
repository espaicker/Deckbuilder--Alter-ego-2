@echo off
cd /d "%~dp0"
echo.
echo ===== Aplicar no site as cartas aprovadas =====
echo.
node tools\canva\aplicar.js %*
echo.
pause
