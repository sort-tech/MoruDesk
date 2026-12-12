<#
.SYNOPSIS
  문서·데이터 스킬이 쓰는 휴대용 파이썬을 %LOCALAPPDATA%\MultiCode\python 에 설치하거나 업데이트합니다.

.DESCRIPTION
  파이썬 묶음(multicode-python-win64.zip, runtime/build-python.sh 로 만듦)을 다음 순서로 찾습니다.
    1) -Zip 인자, 또는 이 스크립트 옆의 multicode-python-win64.zip  (인터넷이 안 되는 PC 용)
    2) GitHub 릴리즈 "python-runtime" 의 첨부 파일
  설치된 버전(multicode-runtime.txt)과 같으면 아무것도 하지 않습니다.
  묶음을 구할 수 없고 PC 에 Python 이 있으면 그 Python 에 라이브러리를 pip 로 설치합니다.
  끝으로 어디서나 부를 수 있는 mc-python 명령(%LOCALAPPDATA%\MultiCode\bin)을 만들고 사용자 PATH 에 넣습니다.
  MoruDesk 데스크톱 앱(파이썬 포함 setup)이 설치돼 있으면 앱이 같은 일을 하므로 아무것도 하지 않습니다.
  관리자 권한은 필요 없습니다.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\install-python.ps1
  powershell -ExecutionPolicy Bypass -File .\install-python.ps1 -Zip D:\multicode-python-win64.zip
#>
[CmdletBinding()]
param(
  [string]$Zip  = '',
  [string]$Repo = 'sort-tech/MoruDesk',
  [switch]$UpdateOnly   # 이미 설치된 경우에만 새 버전 확인 (자동 업데이트용)
)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Ok($m)   { Write-Host "    $m" -ForegroundColor Green }
function Warn($m) { Write-Host "    $m" -ForegroundColor Yellow }

$Root    = Join-Path $env:LOCALAPPDATA 'MultiCode'
$PyDir   = Join-Path $Root 'python'
$BinDir  = Join-Path $Root 'bin'
$Marker  = 'multicode-runtime.txt'
# 묶음 없이 PC 의 Python 을 쓸 때 pip 로 넣는 것. runtime\requirements.txt 와 같은 목록 (pip 제외, CI 가 확인).
# pip 는 하나만 실패해도 전부 안 넣으므로, 꼭 필요한 것과 나머지를 나눠 설치한다.
$Libs    = @('pandas', 'pyarrow', 'python-calamine', 'charset-normalizer', 'duckdb', 'openpyxl', 'xlsxwriter', 'xlrd', 'python-docx', 'python-pptx', 'pypdf', 'matplotlib')
$MoreLibs = @('pypdfium2', 'pdfplumber', 'python-hwpx', 'pywin32', 'seaborn', 'plotly', 'scipy', 'statsmodels', 'scikit-learn')
$Here    = Split-Path -Parent $MyInvocation.MyCommand.Path

function Installed-Version {
  $f = Join-Path $PyDir $Marker
  if ((Test-Path -LiteralPath $f) -and (Test-Path -LiteralPath (Join-Path $PyDir 'python.exe'))) { return (Get-Content -LiteralPath $f -Raw).Trim() }
  return ''
}
function Zip-Version($path) {
  $z = [IO.Compression.ZipFile]::OpenRead($path)
  try {
    $e = $z.GetEntry($Marker)
    if (-not $e) { return '' }
    $r = New-Object IO.StreamReader($e.Open()); try { return $r.ReadToEnd().Trim() } finally { $r.Dispose() }
  } finally { $z.Dispose() }
}
function Bytes-Text($c) { if ($c -is [byte[]]) { [Text.Encoding]::UTF8.GetString($c) } else { "$c" } }

# MoruDesk 데스크톱 앱 setup 에는 파이썬이 들어 있고, 앱이 켜질 때 mc-python 을 등록한다. 그 경우 따로 설치하지 않는다.
$appPython = Get-ChildItem "$env:LOCALAPPDATA\Programs\MoruDesk\resources\python\python.exe", "$env:LOCALAPPDATA\Programs\*\resources\python\python.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
if ($appPython) {
  Ok "MoruDesk 앱에 들어 있는 파이썬을 사용합니다: $($appPython.DirectoryName)"
  return
}

$installed = Installed-Version
if ($UpdateOnly -and -not $installed) { return }

# ------------------------------------------------ 1. 묶음 찾기
$tmp = $null
if (-not $Zip) {
  $side = Join-Path $Here 'multicode-python-win64.zip'
  if (Test-Path -LiteralPath $side) { $Zip = $side }
}
if ($Zip) {
  $want = Zip-Version $Zip
  if (-not $want) { throw "$Zip 은 MoruDesk 파이썬 묶음이 아닙니다 ($Marker 없음)." }
  Ok "파일 사용: $Zip ($want)"
} else {
  try {
    $gh = @{ 'User-Agent' = 'multicode-installer'; Accept = 'application/vnd.github+json' }
    if ($env:MULTICODE_GITHUB_TOKEN) { $gh.Authorization = "Bearer $env:MULTICODE_GITHUB_TOKEN" }  # 비공개 저장소일 때만
    $rel = Invoke-RestMethod -Headers $gh -TimeoutSec 20 "https://api.github.com/repos/$Repo/releases/tags/python-runtime"
    $zipAsset = $rel.assets | Where-Object { $_.name -eq 'multicode-python-win64.zip' } | Select-Object -First 1
    $verAsset = $rel.assets | Where-Object { $_.name -eq 'multicode-python-win64.version' } | Select-Object -First 1
    if (-not $zipAsset) { throw '릴리즈에 multicode-python-win64.zip 이 없습니다.' }
    $gh.Accept = 'application/octet-stream'
    $want = if ($verAsset) { (Bytes-Text (Invoke-WebRequest -UseBasicParsing -Headers $gh -TimeoutSec 20 $verAsset.url).Content).Trim() } else { '' }
    if ($want -and $want -eq $installed) {
      Ok "이미 최신입니다 ($installed)"
    } else {
      $tmp = Join-Path $env:TEMP ("multicode-py-" + [guid]::NewGuid().ToString('N') + '.zip')
      Write-Host ("    내려받는 중 ({0:N0} MB) ..." -f ($zipAsset.size / 1MB))
      $old = $ProgressPreference; $ProgressPreference = 'SilentlyContinue'   # 진행 표시줄이 내려받기를 크게 느리게 함
      try { Invoke-WebRequest -UseBasicParsing -Headers $gh -TimeoutSec 900 $zipAsset.url -OutFile $tmp } finally { $ProgressPreference = $old }
      $Zip = $tmp
      $want = Zip-Version $Zip
    }
  } catch {
    Warn ("파이썬 묶음을 내려받지 못했습니다: " + $_.Exception.Message)
  }
}

# ------------------------------------------------ 2. 풀기 (새 폴더에 푼 뒤 바꿔치기)
try {
  if ($Zip -and $want -ne $installed) {
    $new = "$PyDir.new"; $bak = "$PyDir.old"
    foreach ($d in @($new, $bak)) { if (Test-Path -LiteralPath $d) { Remove-Item -LiteralPath $d -Recurse -Force } }
    New-Item -ItemType Directory -Force $Root | Out-Null
    Write-Host '    압축 푸는 중 ...'
    [IO.Compression.ZipFile]::ExtractToDirectory($Zip, $new)
    if (Test-Path -LiteralPath $PyDir) {
      try { Rename-Item -LiteralPath $PyDir 'python.old' } catch { Remove-Item -LiteralPath $new -Recurse -Force; throw '파이썬이 실행 중이라 바꿀 수 없습니다. MoruDesk 를 종료하고 다시 실행하세요.' }
    }
    Rename-Item -LiteralPath $new 'python'
    if (Test-Path -LiteralPath $bak) { Remove-Item -LiteralPath $bak -Recurse -Force -ErrorAction SilentlyContinue }
    $installed = Installed-Version
    Ok "설치 완료: $PyDir ($installed)"
  } elseif ($installed) {
    Ok "설치되어 있음: $PyDir ($installed)"
  }
} finally {
  if ($tmp) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
}

# ------------------------------------------------ 3. 묶음이 없으면 PC 의 Python 사용
$pyExe = if ($installed) { Join-Path $PyDir 'python.exe' } else { $null }
if (-not $pyExe) {
  $sys = Get-Command python -ErrorAction SilentlyContinue
  if ($sys -and $sys.Source -notmatch 'WindowsApps') {
    Warn "휴대용 파이썬이 없어 PC 의 Python 을 씁니다: $($sys.Source)"
    & $sys.Source -m pip install --user --quiet --disable-pip-version-check @Libs
    if ($LASTEXITCODE -ne 0) { Warn 'pip 설치 실패. 인터넷 연결을 확인하세요.' }
    foreach ($lib in $MoreLibs) {
      & $sys.Source -m pip install --user --quiet --disable-pip-version-check $lib
      if ($LASTEXITCODE -ne 0) { Warn "$lib 을(를) 설치하지 못했습니다. 이 라이브러리를 쓰는 기능만 빠집니다." }
    }
    $pyExe = $sys.Source
  } else {
    Warn '파이썬을 설치하지 못했습니다. multicode-python-win64.zip 을 install.cmd 옆에 두고 다시 실행하세요.'
    return
  }
}

# ------------------------------------------------ 4. mc-python 명령 + PATH
New-Item -ItemType Directory -Force $BinDir | Out-Null
# cmd 는 배치 파일을 OEM 코드 페이지(CP949)로 읽으므로, 사용자 폴더 이름이 한글이면 경로를 그대로 적으면 깨진다.
$batchExe = if ($pyExe.StartsWith($env:LOCALAPPDATA + '\', [StringComparison]::OrdinalIgnoreCase)) { '%LOCALAPPDATA%' + $pyExe.Substring($env:LOCALAPPDATA.Length) } else { $pyExe }
$cmd = @"
@echo off
set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"
set "MPLBACKEND=Agg"
"$batchExe" %*
"@
[IO.File]::WriteAllText((Join-Path $BinDir 'mc-python.cmd'), $cmd.Replace("`r`n", "`n").Replace("`n", "`r`n"), (New-Object Text.UTF8Encoding $false))
# Git Bash 등 bash 셸용 (확장자 없는 파일; cmd/PowerShell 은 무시)
$sh = "#!/bin/sh`nexport PYTHONUTF8=1 PYTHONIOENCODING=utf-8 MPLBACKEND=Agg`nexec `"$($pyExe.Replace('\', '/'))`" `"`$@`"`n"
[IO.File]::WriteAllText((Join-Path $BinDir 'mc-python'), $sh, (New-Object Text.UTF8Encoding $false))

$key  = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
$path = [string]$key.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
if (($path -split ';') -notcontains $BinDir) {
  $newPath = if ($path.TrimEnd(';')) { $path.TrimEnd(';') + ';' + $BinDir } else { $BinDir }
  $key.SetValue('Path', $newPath, [Microsoft.Win32.RegistryValueKind]::ExpandString)
  Ok "사용자 PATH 에 추가: $BinDir"
}
$key.Close()
# 환경변수 변경을 다른 프로그램에 알림 (이 호출이 WM_SETTINGCHANGE 를 보냄)
[Environment]::SetEnvironmentVariable('MULTICODE_HOME', $Root, 'User')
if (($env:Path -split ';') -notcontains $BinDir) { $env:Path = "$env:Path;$BinDir" }

# 파이썬이 stderr 에 경고 한 줄만 써도 Windows PowerShell 은 ErrorActionPreference=Stop 에서 설치 실패로 멈춘다.
$check = & { $ErrorActionPreference = 'Continue'; & (Join-Path $BinDir 'mc-python.cmd') -c "import pandas, duckdb, docx, pptx, openpyxl, pypdf; print('ok')" 2>&1 | ForEach-Object { "$_" } }
if ("$check" -match 'ok') { Ok 'mc-python 확인 완료' } else { Warn "mc-python 확인 실패: $check" }
