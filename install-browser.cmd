@echo off
rem 더블클릭: 브라우저 제어(선택) 설치. MoruDesk 가 크롬이나 Edge 에서 웹 작업을 하게 한다. 제거: install-browser.cmd -Remove
chcp 65001 >nul
if not exist "%~dp0install-browser.ps1" (
  echo 압축을 먼저 풀고, 푼 폴더에서 install-browser.cmd 를 더블클릭하세요.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-browser.ps1" %*
pause
