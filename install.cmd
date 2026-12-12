@echo off
rem 더블클릭: 앱 설치(옆에 MoruDesk-Setup*.exe 가 있으면) + config.json 의 게이트웨이 주소·키로 연결 + 앱 실행
chcp 65001 >nul
rem zip 안에서 바로 누르면 이 파일만 임시 폴더에 풀려 옆의 스크립트가 없다
if not exist "%~dp0install-opencode.ps1" (
  echo 압축을 먼저 풀고, 푼 폴더에서 install.cmd 를 더블클릭하세요.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-opencode.ps1" -InstallApp -Launch %*
rem PowerShell 은 음수로 끝나기도 해서 "if errorlevel 1" 로는 놓친다
if not "%errorlevel%"=="0" pause
