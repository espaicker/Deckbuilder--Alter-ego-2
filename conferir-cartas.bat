@echo off
cd /d "%~dp0"
echo.
echo ===== Conferir cartas do Canva com o banco do site =====
echo.
node tools\canva\conferir.js %*
echo.
pause
