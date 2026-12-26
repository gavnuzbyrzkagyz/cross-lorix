@echo off
chcp 65001 >nul
title Cross-Lorix
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 22 or newer: https://nodejs.org & pause & exit /b)
if not exist node_modules call npm install --omit=dev
node index.js
pause
