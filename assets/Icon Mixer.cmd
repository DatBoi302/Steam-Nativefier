@echo off
title Icon Mixer
python "%~dp0..\Docs\tools\icon_server.py"
if errorlevel 1 pause
