@echo off
rem Runs Cleany on this computer: double-click it. The first time it installs everything and creates the
rem database; then it starts the dashboard and its two APIs (see scripts\run-local.ps1).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\run-local.ps1"
echo.
pause
