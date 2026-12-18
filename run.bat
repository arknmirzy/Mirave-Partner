@echo off
chcp 65001 >nul
cd /d "%~dp0app"
if not exist node_modules\electron (echo Jalankan setup.bat dulu. & pause & exit /b 1)
call npx electron .
if errorlevel 1 pause
