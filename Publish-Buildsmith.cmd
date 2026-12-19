@echo off
setlocal
powershell.exe -NoProfile -File "%~dp0desktop\Publish.ps1"
set "result=%ERRORLEVEL%"
pause
exit /b %result%
