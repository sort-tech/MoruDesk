<#
.SYNOPSIS
  브라우저 제어(선택): MoruDesk 가 이 PC 의 크롬이나 Edge 에서 웹 작업을 하게 합니다.

.DESCRIPTION
  오픈소스 browse(https://github.com/anomalyco/browse, MIT)를 설치하고 연결합니다.
  1) browse 프로그램을 %USERPROFILE%\.local\bin 에 설치 (정해 둔 버전만, 받은 파일의 SHA-256 확인, 자동 업데이트 끔)
  2) opencode.json 에 MCP 서버 browse 로 등록
  3) MoruDesk 브라우저 연결 확장(browse 확장을 MoruDesk 이름으로 바꾼 것)을 %LOCALAPPDATA%\MoruDesk\browser-extension 에
     두고, 크롬(없으면 Edge)에 안내 페이지를 열어 사용자가 그 폴더를 한 번 추가하면 연결

  확장은 스토어에 없는 폴더 확장이라 브라우저가 사용자에게만 추가를 허용합니다. 처음 한 번만 직접 추가하면 되고,
  그 뒤에는 MoruDesk 가 업데이트 때 폴더를 새 버전으로 바꿉니다(브라우저를 다시 켜면 반영).
  확장 폴더는 앱의 resources\browser-control\extension 에 있습니다 (저장소의 browser-extension\build.py 로 만듦).
  인터넷에서 받을 수 없는 PC 는 아래 $File 을 이 스크립트 옆에 두면 그 파일을 씁니다.

.EXAMPLE
  install-browser.cmd            설치 (다시 실행하면 이어서 연결)
  install-browser.cmd -Remove    제거
#>
[CmdletBinding()]
param(
  [switch]$Remove,
  [int]$WaitMinutes = 10   # 확장을 추가할 때까지 기다리는 시간
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
function Step($m) { Write-Host "`n==> $m" -ForegroundColor Cyan }
function Ok($m)   { Write-Host "    $m" -ForegroundColor Green }
function Warn($m) { Write-Host "    $m" -ForegroundColor Yellow }

# 버전을 올릴 때는 두 값과 browser-extension\build.py 의 확장 버전을 함께 바꾼다. baseline 은 AVX2 가 없는 PC 에서도 돈다.
$Version = '0.5.1'
$Sha256  = 'cbae30a806677d28acf0b61d07b611cd643ea57873cbc87242b1518e277e30d6'
$File    = "browse-windows-x64-baseline-$Version.tgz"
$Url     = "https://registry.npmjs.org/@opencode/browse-windows-x64-baseline/-/$File"
$Bin     = Join-Path $env:USERPROFILE '.local\bin'
$Exe     = Join-Path $Bin 'browse.exe'

# MoruDesk 브라우저 연결 확장. ID 는 manifest 의 공개키로 정해져 어느 PC 에서나 같다 (browser-extension\build.py).
$ExtId     = 'kaphjpleglnogppghlofghngmenphkbb'
$OldExtId  = 'mfnicocicmmlkpjnaffgihfjhdgjkdjg'   # 예전에 쓰던 Chrome 웹 스토어의 OpenCode Browse
$ExtSource = Join-Path $PSScriptRoot 'extension'
$ExtDir    = Join-Path $env:LOCALAPPDATA 'MoruDesk\browser-extension'
$Guide     = Join-Path $PSScriptRoot 'guide.html'

# browse 는 이 값의 확장만 받아들이고 짝짓기 페이지도 이 확장으로 연다. 이 스크립트가 부르는 browse 와 중계는 물론,
# 나중에 MoruDesk 가 띄우는 browse 도 이어받도록 사용자 환경 변수로도 둔다 (앱도 시작할 때 넣는다).
$env:OPENCODE_BROWSER_STORE_ID = $ExtId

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
  if (Test-Path -LiteralPath $Exe) {
    $r = Invoke-Browse @('uninstall')
    if ($r.code -ne 0) { throw "제거하지 못했습니다: $($r.text)" }
  }
  Remove-Item -LiteralPath $ExtDir -Recurse -Force -ErrorAction SilentlyContinue
  [Environment]::SetEnvironmentVariable('OPENCODE_BROWSER_STORE_ID', $null, 'User')
  Ok '제거했습니다. 브라우저의 확장 프로그램 화면에서 MoruDesk 브라우저 연결도 삭제하고, MoruDesk 를 다시 켜 주세요.'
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
[Environment]::SetEnvironmentVariable('OPENCODE_BROWSER_STORE_ID', $ExtId, 'User')
$r = Invoke-Browse @('install', '--agent', 'opencode', '--no-open', '--no-wait', '--no-modify-path')
if ($r.code -ne 0) { throw "MoruDesk 설정에 등록하지 못했습니다: $($r.text)" }
# 이미 돌던 중계는 예전 환경으로 떠 있을 수 있다: 이 환경으로 다시 띄운다 (열린 탭은 그대로)
$null = Invoke-Browse @('restart') 30
Ok 'MoruDesk 에 등록했습니다'

# ---------------------------------------------------------------- 3. 브라우저 확장
Step '브라우저 확장 연결'
if (-not (Test-Path -LiteralPath (Join-Path $ExtSource 'manifest.json'))) { throw "확장 폴더가 없습니다: $ExtSource" }
# 브라우저는 이 폴더를 그대로 읽는다. 버전이 다를 때만 바꾼다 (MoruDesk 도 시작할 때 같은 일을 한다).
function Get-ExtVersion($dir) { try { (Get-Content -LiteralPath (Join-Path $dir 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version } catch { $null } }
$extVersion = Get-ExtVersion $ExtSource
if ((Get-ExtVersion $ExtDir) -ne $extVersion) {
  if (Test-Path -LiteralPath $ExtDir) { Get-ChildItem -LiteralPath $ExtDir -Force | Remove-Item -Recurse -Force }
  else { New-Item -ItemType Directory -Force $ExtDir | Out-Null }
  Copy-Item -Path (Join-Path $ExtSource '*') -Destination $ExtDir -Recurse -Force
}
Ok "확장 폴더: $ExtDir ($extVersion)"

$browsers = @(
  @{ name = '크롬'; key = 'chrome'; data = "$env:LOCALAPPDATA\Google\Chrome\User Data"; path = 'Google\Chrome\Application\chrome.exe' },
  @{ name = 'Edge'; key = 'edge'; data = "$env:LOCALAPPDATA\Microsoft\Edge\User Data"; path = 'Microsoft\Edge\Application\msedge.exe' }
)
function Find-Browser($b) {
  foreach ($root in $env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA) {
    if ($root -and (Test-Path -LiteralPath (Join-Path $root $b.path))) { return (Join-Path $root $b.path) }
  }
}
# 각 프로필의 설정 파일에서 확장을 찾는다. 지운 확장도 "<ID>":{...} 흔적이 남으므로, 설치된 확장에만 있는 "path" 를 본다.
function Test-Installed([string]$Text, [string]$Id) {
  $i = 0
  while (($i = $Text.IndexOf("`"$Id`":{", $i)) -ge 0) {
    $start = $i + $Id.Length + 3; $depth = 0; $quoted = $false; $escaped = $false; $k = $start
    for (; $k -lt $Text.Length; $k++) {
      $c = $Text[$k]
      if ($quoted) { if ($escaped) { $escaped = $false } elseif ($c -eq '\') { $escaped = $true } elseif ($c -eq '"') { $quoted = $false }; continue }
      if ($c -eq '"') { $quoted = $true } elseif ($c -eq '{') { $depth++ } elseif ($c -eq '}') { $depth--; if ($depth -eq 0) { break } }
    }
    if ($Text.Substring($start, $k - $start).Contains('"path":"')) { return $true }
    $i = $k
  }
  return $false
}
# 쓰고 있는 프로필: 마지막에 쓴 것과 함께 열려 있던 것들(Local State). 앱(morudesk-browser-control-files.ts)도 같다.
# 오래 안 쓴 프로필에만 있는 확장은 쓰이지 않으므로 없는 것으로 본다.
function Get-Profiles($b) {
  $state = try { ([IO.File]::ReadAllText("$($b.data)\Local State") | ConvertFrom-Json).profile } catch { $null }
  $names = @($state.last_used) + @($state.last_active_profiles) | Where-Object { $_ -and $_ -notmatch '[\\/]' -and $_ -notmatch '^\.\.?$' }
  if (-not $names) { $names = @('Default') }
  return @($names | Select-Object -Unique)
}
# 확장이 설치된 프로필들 (@{ b; profile }). -All 이면 쓰지 않는 프로필도 본다.
function Find-Extension([string]$Id = $ExtId, [switch]$All) {
  foreach ($b in $browsers) {
    if (-not (Test-Path -LiteralPath $b.data)) { continue }
    $names = if ($All) { Get-ChildItem -LiteralPath $b.data -Directory | ForEach-Object Name } else { Get-Profiles $b }
    foreach ($profile in $names) {
      foreach ($name in 'Secure Preferences', 'Preferences') {
        $text = try { [IO.File]::ReadAllText((Join-Path $b.data "$profile\$name")) } catch { '' }
        if (Test-Installed $text $Id) { [pscustomobject]@{ b = $b; profile = $profile }; break }
      }
    }
  }
}
function Test-Extension([string]$Id = $ExtId) { [bool](Find-Extension $Id | Select-Object -First 1) }
function Test-Connected {
  try { [bool]((Invoke-Browse @('status', '--json') 20).text | ConvertFrom-Json).connected } catch { $false }
}

if (Test-Connected) { Ok '이미 연결되어 있습니다'; return }
$found = Find-Extension | Select-Object -First 1
if (-not $found) {
  $use = $browsers | Where-Object { Find-Browser $_ } | Select-Object -First 1
  if (-not $use) { Warn "크롬이나 Edge 를 찾지 못했습니다. 설치한 뒤 install-browser.cmd 를 다시 실행하세요."; return }
  # 브라우저 내부 화면(chrome://extensions)은 밖에서 열 수 없어서, 방법을 적은 안내 페이지를 연다.
  $page = ([uri]$Guide).AbsoluteUri + '?b=' + $use.key + '&dir=' + [uri]::EscapeDataString($ExtDir)
  Start-Process (Find-Browser $use) -ArgumentList $page
  Write-Host "    $($use.name) 에 열린 안내대로 MoruDesk 브라우저 연결 확장을 추가해 주세요."
  Write-Host "    (새 탭에서 확장 화면 → 개발자 모드 → 압축해제된 확장 프로그램 로드 → 이 폴더 선택: $ExtDir)"
  Write-Host "    추가하면 자동으로 이어집니다. $WaitMinutes 분 동안 기다립니다."
  # 안내가 어느 프로필에 열리든 사용자가 추가한 그 프로필과 짝짓는다: 전에 없던 프로필에 생기기를 기다린다
  $before = @(Find-Extension -All | ForEach-Object { "$($_.b.key)/$($_.profile)" })
  $until = (Get-Date).AddMinutes($WaitMinutes)
  while (-not ($found = Find-Extension -All | Where-Object { "$($_.b.key)/$($_.profile)" -notin $before } | Select-Object -First 1)) {
    if ((Get-Date) -ge $until) { Warn '아직 확장이 없습니다. 나중에 install-browser.cmd 를 다시 실행하면 이어서 연결합니다.'; return }
    Start-Sleep -Seconds 2
  }
}
# 짝짓기: browse 가 주는 코드를 확장이 있는 그 프로필로 직접 연다. browse install 이 열게 두면 브라우저가 고른
# 다른 프로필 창에 열려 "차단됨"이 될 수 있다. 전에 짝지은 확장이면 코드를 쓰지 않고 스스로 다시 붙는다.
Write-Host "    $($found.b.name) ($($found.profile)) 와 연결합니다."
$id = [guid]::NewGuid().ToString('N')
$out = Join-Path $env:TEMP "browse-pair-$id.out"
$pair = Start-Process $Exe -ArgumentList 'pair', '--wait-seconds', '90' -WindowStyle Hidden -PassThru -RedirectStandardOutput $out -RedirectStandardError "$out.err"
$null = $pair.Handle
try {
  $code = $null; $until = (Get-Date).AddSeconds(20)
  while (-not $code -and (Get-Date) -lt $until -and -not $pair.HasExited) {
    Start-Sleep -Milliseconds 500
    $text = Get-Content -LiteralPath $out -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
    if ($text -match 'Pairing code:\s*([0-9A-Za-z-]{8,9})') { $code = $Matches[1] }
  }
  if (-not $code) { throw "연결 코드를 받지 못했습니다: $((Get-Content -LiteralPath $out, "$out.err" -Raw -Encoding UTF8 -ErrorAction SilentlyContinue) -join ' ')" }
  $link = "chrome-extension://$ExtId/welcome.html#code=$code"
  Start-Process (Find-Browser $found.b) -ArgumentList "--profile-directory=`"$($found.profile)`"", $link
  $until = (Get-Date).AddSeconds(100)
  while (-not (Test-Connected) -and (Get-Date) -lt $until) { Start-Sleep -Seconds 2 }
} finally {
  if (-not $pair.HasExited) { $pair.Kill() }
  Remove-Item -LiteralPath $out, "$out.err" -ErrorAction SilentlyContinue
}
if (Test-Extension $OldExtId) { Warn '예전 OpenCode Browse 확장은 이제 쓰지 않습니다. 브라우저의 확장 프로그램 화면에서 삭제해 주세요.' }
if (Test-Connected) { Ok '연결되었습니다. MoruDesk 를 다시 켠 뒤 "크롬으로 ○○ 사이트를 열어 정리해줘"처럼 시켜 보세요.' }
else { throw '확장은 있지만 연결되지 않았습니다. 크롬(또는 Edge)을 켠 채로 다시 눌러 주세요.' }
