<#
.SYNOPSIS
  Cloudflare Access 터널로 외부 LiteLLM 게이트웨이에 연결하고, 처음이면 설치까지 한 뒤 MoruDesk 를 실행합니다.

.DESCRIPTION
  1) 터널 주소는 기본값 llm-test.opsora.dev, 포트 4100. 바꿀 때만 config.json 의 tunnel.hostname/localport
     (예전 패키지는 site.txt) 또는 인자로 덮어씀
  2) MoruDesk 가 없을 때만 같은 폴더의 MoruDesk-Setup*.exe 로 조용히 설치 (이미 있으면 넘어감).
     예전 MultiCode 만 있으면 설치해서 MoruDesk 로 옮김 (setup 이 없으면 예전 앱을 그대로 씀)
  3) cloudflared.exe 를 찾고, 없으면 공식 GitHub 릴리즈에서 받아 %LOCALAPPDATA%\MultiCode 에 둠
  4) cloudflared access login: 브라우저가 열리면 이메일 입력 → 메일로 온 1회용 번호 입력
  5) 터널을 최소화된 창으로 띄움 (그 창을 닫으면 연결이 끊김)
  6) http://127.0.0.1:<localport>/health/liveliness 로 연결 확인
  7) 이 게이트웨이로 설치된 적이 없으면 install-opencode.ps1 실행 (config.json 에 apiKey 가 없으면 키 입력)
  8) MoruDesk 앱 실행

.EXAMPLE
  connect.cmd
  connect.cmd -Hostname llm.example.com -LocalPort 4200
  connect.cmd -NoLaunch
#>
[CmdletBinding()]
param(
  [string]$Hostname  = '',
  [int]   $LocalPort = 0,
  [switch]$NoInstall,
  [switch]$NoLaunch
)

$ErrorActionPreference = 'Stop'
function Step($m) { Write-Host "`n==> $m" -ForegroundColor Cyan }
function Ok($m)   { Write-Host "    $m" -ForegroundColor Green }
function Warn($m) { Write-Host "    $m" -ForegroundColor Yellow }

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

# ---------------------------------------------------------------- 1. 접속 설정
Step '접속 설정'
$site = @{}
$configFile = Join-Path $ScriptDir 'config.json'
$siteFile = Join-Path $ScriptDir 'site.txt'
if (Test-Path $configFile) {
  try { $json = Get-Content $configFile -Raw -Encoding UTF8 | ConvertFrom-Json }
  catch { throw "config.json 을 읽지 못했습니다 (JSON 형식 확인): $($_.Exception.Message)" }
  # 보통은 비워 둔다 (기본 터널). 다른 터널을 쓸 때만 "tunnel": { "hostname": ..., "localport": ... }
  if ($json.tunnel) { $site['hostname'] = "$($json.tunnel.hostname)"; $site['localport'] = "$($json.tunnel.localport)" }
} elseif (Test-Path $siteFile) {
  foreach ($line in Get-Content -Encoding UTF8 $siteFile) {
    $t = $line.Trim()
    if (-not $t -or $t.StartsWith('#')) { continue }
    $kv = $t -split '=', 2
    if ($kv.Count -eq 2) { $site[$kv[0].Trim().ToLower()] = $kv[1].Trim() }
  }
}
if (-not $Hostname)  { $Hostname  = $(if ($site['hostname']) { $site['hostname'] } else { 'llm-test.opsora.dev' }) }
if (-not $LocalPort) { $LocalPort = [int]($(if ($site['localport']) { $site['localport'] } else { 4100 })) }
$Hostname   = ($Hostname -replace '^https?://', '').TrimEnd('/')
$GatewayUrl = "http://127.0.0.1:$LocalPort"
Ok "터널 주소: $Hostname  →  이 PC: $GatewayUrl"

# ---------------------------------------------------------------- 2. 앱 확인 (없으면 옆의 MoruDesk-Setup*.exe 로 설치)
function Find-App {
  # MoruDesk 는 Programs\MoruDesk, 예전 MultiCode 1.0.x 는 Programs\ai.opencode.desktop (공식 OpenCode 와 같은 폴더라 exe 이름으로 구분)
  foreach ($d in @("$env:LOCALAPPDATA\Programs\MoruDesk", "$env:LOCALAPPDATA\Programs\ai.opencode.desktop", "$env:LOCALAPPDATA\Programs\MultiCode")) {
    if (-not (Test-Path $d)) { continue }
    $exe = Get-ChildItem $d -Filter *.exe -File |
           Where-Object { $_.Name -in 'MoruDesk.exe', 'MultiCode.exe' } |
           Select-Object -First 1
    if ($exe) { return $exe }
  }
  return $null
}
$found = Find-App
$setup = Get-ChildItem $ScriptDir -Filter 'MoruDesk-Setup*.exe' -File | Sort-Object Name | Select-Object -Last 1
if (-not $found -or ($found.Name -eq 'MultiCode.exe' -and $setup)) {
  if ($setup) {
    Step "앱 설치: $($setup.Name) (1분쯤 걸립니다)"
    Start-Process $setup.FullName -ArgumentList '/S' -Wait
    if ((Find-App).Name -ne 'MoruDesk.exe') { throw '앱 설치가 끝나지 않았습니다. 설치를 마친 뒤 connect.cmd 를 다시 누르세요.' }
    Ok '앱 설치 완료'
  } elseif (-not (Get-Command opencode -ErrorAction SilentlyContinue)) {
    throw '앱이 없습니다. 이 폴더의 MoruDesk-Setup 파일로 먼저 설치하세요.'
  }
}

function Test-Gateway {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 "$GatewayUrl/health/liveliness"
    return $r.StatusCode -eq 200
  } catch { return $false }
}
function Test-PortInUse {
  $c = New-Object Net.Sockets.TcpClient
  try { $c.Connect('127.0.0.1', $LocalPort); return $true } catch { return $false } finally { $c.Close() }
}

# ---------------------------------------------------------------- 3~6. 터널
if (Test-Gateway) {
  Ok '이미 연결되어 있습니다.'
} else {
  if (Test-PortInUse) {
    throw "이 PC 의 $LocalPort 포트를 다른 프로그램이 쓰고 있습니다. 작업 표시줄의 'MoruDesk tunnel' 창을 닫거나, config.json 의 tunnel 항목에 다른 localport 를 적으세요 (예: 4200)."
  }

  Step 'cloudflared 확인'
  $cfDir = Join-Path $env:LOCALAPPDATA 'MultiCode'
  $cf = $null
  foreach ($p in @((Join-Path $ScriptDir 'cloudflared.exe'), (Join-Path $cfDir 'cloudflared.exe'))) {
    if (Test-Path $p) { $cf = $p; break }
  }
  if (-not $cf) {
    $cmd = Get-Command cloudflared -ErrorAction SilentlyContinue
    if ($cmd) { $cf = $cmd.Source }
  }
  if (-not $cf) {
    New-Item -ItemType Directory -Force $cfDir | Out-Null
    $cf  = Join-Path $cfDir 'cloudflared.exe'
    $url = 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe'
    Write-Host "    내려받는 중: $url"
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $ProgressPreference = 'SilentlyContinue'
    Invoke-WebRequest -UseBasicParsing $url -OutFile $cf
  }
  Ok "사용: $cf"

  Step '로그인 (이메일 1회용 번호)'
  Write-Host '    브라우저가 열리면: 등록된 이메일 입력 → 메일로 온 번호 입력 → 이 창으로 돌아오세요.'
  & $cf access login "https://$Hostname" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw '로그인에 실패했습니다. 등록된 이메일인지 확인하세요.' }
  Ok '로그인 완료'

  Step '터널 열기'
  $title = "MoruDesk tunnel $Hostname - close this window to disconnect"
  $inner = "title $title & `"$cf`" access tcp --hostname $Hostname --url 127.0.0.1:$LocalPort"
  Start-Process -FilePath $env:ComSpec -ArgumentList '/c', $inner -WindowStyle Minimized | Out-Null

  $ok = $false
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Seconds 1
    if (Test-Gateway) { $ok = $true; break }
  }
  if (-not $ok) {
    throw '터널은 열렸지만 게이트웨이가 응답하지 않습니다. 관리자에게 서버(4100) 상태 확인을 요청하세요.'
  }
  Ok "연결됨 (작업 표시줄에 최소화된 'MoruDesk tunnel' 창이 있습니다)"
}

# ---------------------------------------------------------------- 7. 처음이면 설치
$savedUrl = [Environment]::GetEnvironmentVariable('LITELLM_BASE_URL', 'User')
$savedKey = [Environment]::GetEnvironmentVariable('LITELLM_API_KEY', 'User')
$installed = $savedKey -and $savedUrl -and ($savedUrl.TrimEnd('/') -eq $GatewayUrl)
if (-not $installed -and -not $NoInstall) {
  Step '처음 연결: 설치를 시작합니다'
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $ScriptDir 'install-opencode.ps1') -GatewayUrl $GatewayUrl
  if ($LASTEXITCODE -ne 0) { throw '설치에 실패했습니다. 위 메시지를 확인하세요.' }
}

# ---------------------------------------------------------------- 8. 프로그램 실행
if (-not $NoLaunch) {
  Step 'MoruDesk 실행'
  $app = Find-App
  if ($app) {
    Start-Process $app.FullName | Out-Null
    Ok "실행: $($app.Name)"
  } else {
    Warn '데스크톱 앱을 찾지 못했습니다. 터미널에서 opencode 를 실행하세요.'
  }
}

Write-Host "`n준비 완료. 사용하는 동안 작업 표시줄의 'MoruDesk tunnel' 창은 닫지 마세요." -ForegroundColor Green
Start-Sleep -Seconds 3
