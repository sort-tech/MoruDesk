<#
.SYNOPSIS
  브라우저 제어(선택): MoruDesk 가 이 PC 의 크롬이나 Edge 에서 웹 작업을 하게 합니다.

.DESCRIPTION
  오픈소스 browse(https://github.com/anomalyco/browse, MIT)를 설치하고 연결합니다.
  1) browse 프로그램을 %USERPROFILE%\.local\bin 에 설치 (정해 둔 버전만, 받은 파일의 SHA-256 확인, 자동 업데이트 끔)
  2) opencode.json 에 MCP 서버 browse 로 등록
  3) 크롬(없으면 Edge)으로 확장 페이지를 열고, 사용자가 확장을 추가하면 연결

  확장 추가는 브라우저가 사용자에게만 허용하므로 직접 눌러야 합니다.
  인터넷에서 받을 수 없는 PC 는 아래 $File 을 이 스크립트 옆에 두면 그 파일을 씁니다.

.EXAMPLE
  install-browser.cmd            설치 (다시 실행하면 이어서 연결)
  install-browser.cmd -Remove    제거
#>
[CmdletBinding()]
param(
  [switch]$Remove,
  [int]$WaitMinutes = 5   # 확장을 추가할 때까지 기다리는 시간
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
function Step($m) { Write-Host "`n==> $m" -ForegroundColor Cyan }
function Ok($m)   { Write-Host "    $m" -ForegroundColor Green }
function Warn($m) { Write-Host "    $m" -ForegroundColor Yellow }

# 버전을 올릴 때는 두 값을 함께 바꾼다. baseline 은 AVX2 가 없는 PC 에서도 돈다.
$Version = '0.4.0'
$Sha256  = '5d0cc85fdccf51a47eceb16ccda00f9551fe42d521f5e124c08835bc215fea62'
$File    = "browse-windows-x64-baseline-$Version.tgz"
$Url     = "https://registry.npmjs.org/@opencode/browse-windows-x64-baseline/-/$File"
$StoreId = 'mfnicocicmmlkpjnaffgihfjhdgjkdjg'
$Store   = "https://chromewebstore.google.com/detail/$StoreId"
$Bin     = Join-Path $env:USERPROFILE '.local\bin'
$Exe     = Join-Path $Bin 'browse.exe'

# browse 는 뒤에서 도는 중계 프로그램을 띄우고 그것이 출력 통로를 물려받는다. 파이프로 받으면 끝나지 않으므로 파일로 받는다.
function Invoke-Browse([string[]]$Argv, [int]$TimeoutSec = 60) {
  $id = [guid]::NewGuid().ToString('N')
  $out = Join-Path $env:TEMP "browse-$id.out"; $err = Join-Path $env:TEMP "browse-$id.err"
  $p = Start-Process $Exe -ArgumentList $Argv -WindowStyle Hidden -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
  $null = $p.Handle   # 없으면 끝난 뒤 ExitCode 가 비어 있다
  $done = $p.WaitForExit($TimeoutSec * 1000)
  if (-not $done) { $p.Kill() }
  $text = (@($out, $err) | ForEach-Object { Get-Content -LiteralPath $_ -Raw -Encoding UTF8 -ErrorAction SilentlyContinue }) -join "`n"
  Remove-Item -LiteralPath $out, $err -Force -ErrorAction SilentlyContinue
  [pscustomobject]@{ code = $(if ($done) { $p.ExitCode } else { -1 }); text = "$text".Trim() }
}

if ($Remove) {
  Step '브라우저 제어 제거'
  if (-not (Test-Path -LiteralPath $Exe)) { Ok '설치되어 있지 않습니다'; return }
  $r = Invoke-Browse @('uninstall')
  if ($r.code -ne 0) { throw "제거하지 못했습니다: $($r.text)" }
  Ok '제거했습니다. 브라우저의 확장 프로그램 화면에서 browse 도 지우고, MoruDesk 를 다시 켜 주세요.'
  return
}

# ---------------------------------------------------------------- 1. 프로그램
Step "브라우저 제어 설치 (browse $Version)"
$have = $null
if (Test-Path -LiteralPath $Exe) {
  try { $have = [version]((Invoke-Browse @('--version') 20).text -replace '[^0-9.].*$', '') } catch { }
}
if ($have -and $have -ge [version]$Version) {
  Ok "이미 설치됨: browse $have"
} else {
  $tmp = Join-Path $env:TEMP ('browse-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force $tmp, $Bin | Out-Null
  try {
    $tgz = Join-Path $PSScriptRoot $File
    if (-not (Test-Path -LiteralPath $tgz)) {
      $tgz = Join-Path $tmp $File
      [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
      try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 120 $Url -OutFile $tgz }
      catch { throw "browse 를 받지 못했습니다. 인터넷 연결을 확인하거나 $File 을 이 폴더에 두고 다시 실행하세요. ($($_.Exception.Message))" }
    }
    if ((Get-FileHash -LiteralPath $tgz -Algorithm SHA256).Hash -ne $Sha256) { throw "$File 의 내용이 예상과 달라 설치하지 않았습니다." }
    & (Join-Path $env:SystemRoot 'System32\tar.exe') -xzf $tgz -C $tmp
    $new = Join-Path $tmp 'package\bin\browse.exe'
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $new)) { throw "$File 의 압축을 풀지 못했습니다." }
    # 실행 중인 exe 는 덮어쓸 수 없지만 이름은 바꿀 수 있다
    Get-ChildItem -LiteralPath $Bin -Filter 'browse.exe.old-*' | Remove-Item -Force -ErrorAction SilentlyContinue
    if (Test-Path -LiteralPath $Exe) { Move-Item -LiteralPath $Exe "$Exe.old-$([guid]::NewGuid().ToString('N').Substring(0, 8))" }
    Copy-Item -LiteralPath $new $Exe
  } finally { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }
  # 서명이 없는 파일이라 스마트 앱 컨트롤이나 회사 정책이 실행을 막을 수 있다
  try { $r = Invoke-Browse @('update', '--mode', 'off') } catch { $r = [pscustomobject]@{ code = -1; text = $_.Exception.Message } }
  if ($r.code -ne 0) { throw "browse 를 실행하지 못했습니다. 이 PC 의 보안 정책이 막았을 수 있습니다. ($($r.text))" }
  Ok '설치 완료 (자동 업데이트 끔)'
}

# ---------------------------------------------------------------- 2. MoruDesk 에 등록
$r = Invoke-Browse @('install', '--agent', 'opencode', '--no-open', '--no-wait', '--no-modify-path')
if ($r.code -ne 0) { throw "MoruDesk 설정에 등록하지 못했습니다: $($r.text)" }
Ok 'MoruDesk 에 등록했습니다'

# ---------------------------------------------------------------- 3. 브라우저 확장
Step '브라우저 확장 연결'
$browsers = @(
  @{ name = '크롬'; data = "$env:LOCALAPPDATA\Google\Chrome\User Data"; path = 'Google\Chrome\Application\chrome.exe' },
  @{ name = 'Edge'; data = "$env:LOCALAPPDATA\Microsoft\Edge\User Data"; path = 'Microsoft\Edge\Application\msedge.exe' }
)
function Find-Browser($b) {
  foreach ($root in $env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA) {
    if ($root -and (Test-Path -LiteralPath (Join-Path $root $b.path))) { return (Join-Path $root $b.path) }
  }
}
# browse 가 확장을 찾는 곳과 같은 파일을 본다. 폴더만 보면 browse 가 아직 못 찾아 기본 브라우저로 설치 페이지를 또 연다.
function Test-Extension {
  foreach ($b in $browsers) {
    foreach ($f in Get-ChildItem -Path "$($b.data)\*\Secure Preferences", "$($b.data)\*\Preferences" -File -ErrorAction SilentlyContinue) {
      if (Select-String -LiteralPath $f.FullName -SimpleMatch "`"$StoreId`":{" -Quiet -ErrorAction SilentlyContinue) { return $true }
    }
  }
  return $false
}
function Test-Connected {
  try { [bool]((Invoke-Browse @('status', '--json') 20).text | ConvertFrom-Json).connected } catch { $false }
}

if (Test-Connected) { Ok '이미 연결되어 있습니다'; return }
if (-not (Test-Extension)) {
  $use = $browsers | Where-Object { Find-Browser $_ } | Select-Object -First 1
  if (-not $use) { Warn "크롬이나 Edge 를 찾지 못했습니다. 설치한 뒤 install-browser.cmd 를 다시 실행하세요."; return }
  Start-Process (Find-Browser $use) -ArgumentList $Store
  Write-Host "    $($use.name) 창에 열린 페이지에서 browse 확장을 추가해 주세요 (Chrome에 추가 → 확장 프로그램 추가)."
  Write-Host "    추가하면 자동으로 이어집니다. $WaitMinutes 분 동안 기다립니다."
  $until = (Get-Date).AddMinutes($WaitMinutes)
  while (-not (Test-Extension)) {
    if ((Get-Date) -ge $until) { Warn '아직 확장이 없습니다. 나중에 install-browser.cmd 를 다시 실행하면 이어서 연결합니다.'; return }
    Start-Sleep -Seconds 2
  }
}
$null = Invoke-Browse @('install', '--agent', 'opencode', '--no-modify-path', '--wait-seconds', '60') 90
# 전에 연결했던 브라우저는 browse 가 바로 끝내고, 확장이 30초 안에 스스로 다시 붙는다
$until = (Get-Date).AddSeconds(40)
while (-not (Test-Connected) -and (Get-Date) -lt $until) { Start-Sleep -Seconds 2 }
if (Test-Connected) { Ok '연결되었습니다. MoruDesk 를 다시 켠 뒤 "크롬으로 ○○ 사이트를 열어 정리해줘"처럼 시켜 보세요.' }
else { Warn '확장은 있지만 연결되지 않았습니다. 브라우저를 켠 채로 install-browser.cmd 를 다시 실행해 주세요.' }
