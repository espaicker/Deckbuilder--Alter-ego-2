@echo off
cd /d "%~dp0"
echo.
echo ===== Copiar cartas do admin local para o projeto =====
echo.
node tools\sincronizarCartas.js %*
echo.
pause
