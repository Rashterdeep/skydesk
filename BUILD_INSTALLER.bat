@echo off
title Build SkyDesk Windows Installer (.exe)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "packaging\windows\build.ps1"
pause
