@echo off
rem ── BDO Crafting Overlay launcher ──
cd /d "%~dp0"
start "" "%~dp0node_modules\electron\dist\electron.exe" .
