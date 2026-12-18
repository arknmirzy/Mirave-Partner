@echo off
chcp 65001 >nul
cd /d "%~dp0"
set PYTHONUTF8=1

where node >nul 2>nul || (echo Pasang dulu Node.js: https://nodejs.org & goto :gagal)
where ollama >nul 2>nul || (echo Pasang dulu Ollama: https://ollama.com/download & goto :gagal)

rem "python" bawaan Windows bisa cuma pintasan ke Store, jadi dicoba benar-benar dijalankan
set "PY="
py -3 -c "import sys" >nul 2>nul && set "PY=py -3"
if not defined PY python -c "import sys" >nul 2>nul && set "PY=python"
if not defined PY (echo Pasang dulu Python dari https://www.python.org/downloads/ & goto :gagal)

if not exist voice\.venv\Scripts\python.exe %PY% -m venv voice\.venv || goto :gagal
voice\.venv\Scripts\python -m pip install -r voice\requirements.txt || goto :gagal
voice\.venv\Scripts\python -m pip install https://github.com/VOICEVOX/voicevox_core/releases/download/0.17.1/voicevox_core-0.17.1-cp310-abi3-win_amd64.whl || goto :gagal
if not exist voice\voicevox_data\models\vvms\0.vvm (
  if not exist voice\voicevox mkdir voice\voicevox
  curl -L -o voice\voicevox\download.exe https://github.com/VOICEVOX/voicevox_core/releases/download/0.17.1/download-windows-x64.exe || goto :gagal
  echo y| voice\voicevox\download.exe --exclude c-api --exclude additional-libraries --models-pattern "[0-4].vvm" -o voice\voicevox_data || goto :gagal
)
voice\.venv\Scripts\python voice\models.py || goto :gagal
pushd app
call npm install || goto :gagal
call npx install-electron || goto :gagal
popd
node pull.js || goto :gagal
voice\.venv\Scripts\python voice\server.py --selftest || goto :gagal
node cek.js || goto :gagal
echo.
echo Selesai. Jalankan run.bat
pause
exit /b 0

:gagal
echo.
echo Ada langkah yang gagal. Screenshot pesan di atas.
pause
exit /b 1
