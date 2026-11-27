@echo off
cd /d "%~dp0"
echo Starting AeroHearth Website App at http://127.0.0.1:8765 ...
start "" http://127.0.0.1:8765
"C:\Users\kushl\AppData\Local\Python\pythoncore-3.15-64\python.exe" server.py
pause
