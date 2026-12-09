@echo off
rem 더블클릭으로 실행: OpenCode 설치 + LiteLLM 게이트웨이 연결
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-opencode.ps1" %*
echo.
pause
