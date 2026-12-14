@echo off
title Masar offline
cd /d "%~dp0"
echo.
echo   Masar offline  -  http://localhost:8080
echo   Open it in Chrome or Edge, then install it from the install button in the address bar.
echo   After installing, the app works even when this window is closed.
echo.
start "" http://localhost:8080
node serve.js
