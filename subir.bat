@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"

echo.
echo ===== Subir mudancas para o GitHub =====

for /f "delims=" %%b in ('git branch --show-current') do set "BR=%%b"
if "%BR%"=="" (
  echo Nao consegui descobrir o branch atual. Nada foi enviado.
  pause
  exit /b 1
)
echo Branch atual: %BR%
echo.

rem --- 1) Salva mudancas pendentes em um commit (com sua confirmacao) ---
git status --porcelain > "%TEMP%\forja_status.txt"
set "SZ=0"
for %%A in ("%TEMP%\forja_status.txt") do set "SZ=%%~zA"
if not "%SZ%"=="0" (
  echo Ha mudancas que ainda NAO foram salvas em um commit:
  echo.
  git status --short
  echo.
  set "RESP="
  set /p "RESP=Salvar tudo isso em um commit agora? (S/N): "
  if /i not "!RESP!"=="S" (
    echo Cancelado. Nada foi enviado.
    pause
    exit /b 1
  )
  set "MSG="
  set /p "MSG=Descreva a mudanca em poucas palavras: "
  if "!MSG!"=="" set "MSG=Atualizacao"
  git add -A
  git commit -m "!MSG!"
  if errorlevel 1 (
    echo Falha ao criar o commit. Nada foi enviado.
    pause
    exit /b 1
  )
)

rem --- 2) Busca o que ja esta no GitHub ---
echo.
echo Buscando novidades do GitHub...
git fetch origin
if errorlevel 1 (
  echo Nao consegui falar com o GitHub. Veja a internet e tente de novo.
  pause
  exit /b 1
)

git rev-parse --verify --quiet "origin/%BR%" >nul
if errorlevel 1 (
  echo Este branch ainda nao existe no GitHub. Criando...
  git push -u origin "%BR%"
  if errorlevel 1 (
    echo Falha no envio.
    pause
    exit /b 1
  )
  goto :fim
)

rem --- 3) Junta o que o GitHub tem com o seu (sem apagar nada de ninguem) ---
echo Juntando com o que ja esta no GitHub...
git pull --rebase origin "%BR%"
if errorlevel 1 (
  echo.
  echo ATENCAO: o mesmo trecho foi mudado aqui e no GitHub. Nada foi enviado.
  echo Para desfazer a juncao e voltar ao estado de antes, rode:  git rebase --abort
  echo Depois peca ajuda e envie uma foto desta tela.
  pause
  exit /b 1
)

rem --- 4) Envia ---
git push origin "%BR%"
if errorlevel 1 (
  echo.
  echo Falha no envio. Nada foi perdido: seus commits continuam salvos aqui.
  pause
  exit /b 1
)

:fim
echo.
echo ===== Pronto! Mudancas enviadas para o GitHub. =====
git log --oneline -3
echo.
pause
endlocal
