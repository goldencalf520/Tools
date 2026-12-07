@echo off
chcp 65001 >nul
cd /d "%~dp0"
if "%WEREAD_HOST%"=="" set WEREAD_HOST=127.0.0.1
if "%WEREAD_PORT%"=="" set WEREAD_PORT=8000
echo 打开 http://%WEREAD_HOST%:%WEREAD_PORT%
node server.js
pause
