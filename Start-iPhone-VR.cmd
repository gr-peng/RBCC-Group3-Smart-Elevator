@echo off
cd /d "%~dp0"
".vr-env\Scripts\python.exe" run_iphone.py
if errorlevel 1 pause
