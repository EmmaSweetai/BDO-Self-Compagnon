@echo off
title BDO Overlay Update Host (keep this window open)
cd /d "%~dp0"
rem use the python that Windows Firewall already allows (RemoteAddress Any, Private+Public)
set "PY=C:\Users\peter\AppData\Local\hermes\tools\python-3.14.9+20261021-win32-x64\python.exe"
if not exist "%PY%" set "PY=python"
echo ================================================================
echo  BDO Crafting Overlay - local update host
echo.
echo  Manifest (this PC) : http://127.0.0.1:8766/release/update.json
echo  Manifest (LAN)     : http://10.0.0.7:8766/release/update.json
echo  Single-file app    : http://127.0.0.1:8766/BDO-Crafting-Overlay-2.3.1.exe
echo  Portable zip       : http://127.0.0.1:8766/BDO-Crafting-Overlay-portable.zip
echo.
echo  Keep this window open while the overlay should be able to update.
echo  Close it (or Ctrl+C) to stop hosting.
echo ================================================================
"%PY%" -m http.server 8766 --directory dist --bind 0.0.0.0
pause
