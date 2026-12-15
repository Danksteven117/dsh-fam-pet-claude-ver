@echo off
rem Double-click to download and install the latest FemmeSoule (Claude edition)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update.ps1" %*
echo.
pause
