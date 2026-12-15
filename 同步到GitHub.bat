@echo off
chcp 65001 >nul
cd /d "%~dp0"
title MedResearch AI - Sync to GitHub
rem Double-click this file to commit all changes and push to GitHub.
rem The interactive logic lives in scripts\sync-github.ps1 (UTF-8, Chinese prompts).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\sync-github.ps1"
echo.
pause
