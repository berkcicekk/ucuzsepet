@echo off
chcp 65001 >nul
title UcuzSepet
cd /d "%~dp0"

rem Python 3.10+ gerekli. Once py launcher, yoksa python denenir.
set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY where python >nul 2>nul && set "PY=python"
if not defined PY goto nopy

if not exist ".venv\Scripts\python.exe" (
  echo Sanal ortam kuruluyor...
  %PY% -m venv .venv || goto nopy
)

echo Paketler kontrol ediliyor...
".venv\Scripts\python.exe" -m pip install -q --disable-pip-version-check -r requirements.txt || goto err

rem Sunucu ayaga kalkinca tarayiciyi ac
start "" cmd /c "timeout /t 4 >nul & start http://127.0.0.1:8000"
echo.
echo UcuzSepet calisiyor: http://127.0.0.1:8000
echo Kapatmak icin bu pencerede Ctrl+C
echo.
".venv\Scripts\python.exe" -m uvicorn app.main:app --host 127.0.0.1 --port 8000
pause
exit /b 0

:nopy
echo Python 3.10+ bulunamadi. https://www.python.org/downloads/ adresinden kur, kurulumda "Add python.exe to PATH" isaretle.
pause
exit /b 1

:err
echo Paket kurulumu basarisiz. Internet baglantisini kontrol et.
pause
exit /b 1
