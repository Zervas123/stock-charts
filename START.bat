@echo off
start http://localhost:4000
powershell.exe -ExecutionPolicy Bypass -File "%~dp0serve.ps1"
