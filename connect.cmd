@echo off
rem 더블클릭으로 실행: 터널 연결(이메일 1회용 번호) + 처음이면 설치 + 프로그램 실행
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0connect.ps1" %*
if errorlevel 1 pause
