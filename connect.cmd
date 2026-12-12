@echo off
rem 더블클릭으로 실행: 터널 연결(이메일 1회용 번호) + 처음이면 설치 + 프로그램 실행
chcp 65001 >nul
rem zip 안에서 바로 누르면 이 파일만 임시 폴더에 풀려 옆의 스크립트가 없다
if not exist "%~dp0connect.ps1" (
  echo 압축을 먼저 풀고, 푼 폴더에서 connect.cmd 를 더블클릭하세요.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0connect.ps1" %*
rem PowerShell 은 음수로 끝나기도 해서 "if errorlevel 1" 로는 놓친다
if not "%errorlevel%"=="0" pause
