@echo off
title BDO Overlay - test the update on this PC
cd /d "%~dp0"
python test_update.py
echo.
echo The overlay just reopened on an older version number.
echo   1. Click the gear  (settings)  in the overlay
echo   2. Click  the Update button  -^> it downloads the patch and restarts itself
echo   3. Footer should show the new version again
echo.
pause
