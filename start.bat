@echo off
chcp 65001 >nul
title Mirave Partner AI
cd /d "%~dp0"
set PYTHONUTF8=1

echo ======================================================
echo   MIRAVE PARTNER AI (3D Desktop Companion)
echo ======================================================
echo.

if not exist app\main.js goto :not_extracted
goto :check_tools

:not_extracted
echo [PERHATIAN PENTING]
echo File aplikasi tidak ditemukan lengkap di folder ini!
echo.
echo Penyebab:
echo Anda membuka start.bat langsung dari dalam file ZIP tanpa mengekstraknya.
echo.
echo Solusi:
echo 1. Tutup jendela ini.
echo 2. Klik kanan file ZIP.
echo 3. Pilih Extract All atau Ekstrak Semua.
echo 4. Buka folder hasil ekstrak tersebut, lalu jalankan start.bat dari sana.
echo ======================================================
echo.
pause
exit /b 1

:check_tools
where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js belum terpasang. Unduh di https://nodejs.org
  pause
  exit /b 1
)

rem "python" bawaan Windows bisa cuma pintasan ke Store, jadi dicoba benar-benar dijalankan
set "PY_CMD="
py -3 -c "import sys" >nul 2>nul && set "PY_CMD=py -3"
if not defined PY_CMD python -c "import sys" >nul 2>nul && set "PY_CMD=python"
if not defined PY_CMD (
  echo [ERROR] Python 3 belum terpasang. Unduh di https://www.python.org/downloads/
  pause
  exit /b 1
)

where ollama >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Ollama belum terpasang. Unduh di https://ollama.com/download
  pause
  exit /b 1
)

:setup_python
if not exist voice\.venv\Scripts\python.exe (
  echo [INFO] Membuat virtual environment Python ^& memasang dependensi suara...
  %PY_CMD% -m venv voice\.venv || goto :setup_failed
  voice\.venv\Scripts\python.exe -m pip install --upgrade pip
  voice\.venv\Scripts\python.exe -m pip install -r voice\requirements.txt || goto :setup_failed
  voice\.venv\Scripts\python.exe -m pip install https://github.com/VOICEVOX/voicevox_core/releases/download/0.17.1/voicevox_core-0.17.1-cp310-abi3-win_amd64.whl || goto :setup_failed
  echo.
)

if not exist voice\voicevox_data\models\vvms\0.vvm (
  echo [INFO] Mengunduh model suara VOICEVOX pertama kali...
  if not exist voice\voicevox mkdir voice\voicevox
  curl -L -o voice\voicevox\download.exe https://github.com/VOICEVOX/voicevox_core/releases/download/0.17.1/download-windows-x64.exe || goto :setup_failed
  echo y| voice\voicevox\download.exe --exclude c-api --exclude additional-libraries --models-pattern "[0-4].vvm" -o voice\voicevox_data || goto :setup_failed
  echo.
)

if exist voice\models.py (
  if not exist voice\models (
    echo [INFO] Menyiapkan model suara offline...
    voice\.venv\Scripts\python.exe voice\models.py || goto :setup_failed
    echo.
  )
)

:setup_node
if not exist app\node_modules (
  echo [INFO] Memasang dependensi Node.js ^& Electron pertama kali...
  pushd app
  call npm install || (popd & goto :setup_failed)
  call npx install-electron || (popd & goto :setup_failed)
  popd
  echo.
)

:setup_ollama
curl -s http://127.0.0.1:11434/api/tags >nul 2>&1
if errorlevel 1 (
  echo [INFO] Menjalankan layanan Ollama di background...
  start "" /B ollama serve >nul 2>&1
  timeout /t 3 /nobreak >nul
)

ollama list | findstr /I "gemma3:4b" >nul 2>&1
if errorlevel 1 (
  echo [INFO] Mengunduh model AI gemma3:4b pertama kali...
  node pull.js || ollama pull gemma3:4b || goto :setup_failed
  echo.
)

:run_app
echo [INFO] Menjalankan Mirave Partner...
echo [INFO] Tutup jendela aplikasi atau tekan Ctrl + C untuk keluar.
echo ======================================================
echo.
cd /d "%~dp0\app"
call npx electron .
if errorlevel 1 pause
exit /b 0

:setup_failed
echo.
echo [ERROR] Ada langkah instalasi yang gagal. Pastikan koneksi internet aktif.
pause
exit /b 1
