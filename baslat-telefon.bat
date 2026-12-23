@echo off
chcp 65001 >nul
title UcuzSepet (telefon)
cd /d "%~dp0"

rem Telefon icin: ayni Wi-Fi agindaki cihazlar erisebilir. Sadece guvendigin aglarda (ev) kullan.
set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY where python >nul 2>nul && set "PY=python"
if not defined PY goto nopy
if not exist ".venv\Scripts\python.exe" (
  echo Sanal ortam kuruluyor...
  %PY% -m venv .venv || goto nopy
)
".venv\Scripts\python.exe" -m pip install -q --disable-pip-version-check -r requirements.txt || goto err

echo.
echo Telefonundan su adreslerden birini ac (ayni Wi-Fi):
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do for /f "tokens=*" %%b in ("%%a") do echo    http://%%b:8000
echo.
echo Windows guvenlik duvari sorarsa "Ozel aglar" icin izin ver.
echo Kapatmak icin bu pencerede Ctrl+C
echo.
".venv\Scripts\python.exe" -m uvicorn app.main:app --host 0.0.0.0 --port 8000
pause
exit /b 0

:nopy
echo Python 3.10+ bulunamadi. https://www.python.org/downloads/ adresinden kur, "Add python.exe to PATH" isaretle.
pause
exit /b 1
:err
echo Paket kurulumu basarisiz. Internet baglantisini kontrol et.
pause
exit /b 1
