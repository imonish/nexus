@echo off
rem The hub and the laptop agent, each in its own window. Close a window to stop it.
start "Nexus hub" powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\run_hub.ps1"
start "Nexus agent" powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\run_agent.ps1"
