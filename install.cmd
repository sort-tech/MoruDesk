@echo off
rem 더블클릭: 앱 설치(옆에 MultiCode-Setup*.exe 가 있으면) + config.json 의 게이트웨이 주소·키로 연결 + 앱 실행
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-opencode.ps1" -InstallApp -Launch %*
if errorlevel 1 pause
