<#
.SYNOPSIS
  Cloudflare Access 터널로 외부 LiteLLM 게이트웨이에 연결하고, 처음이면 설치까지 한 뒤 MoruDesk 를 실행합니다.

.DESCRIPTION
  1) 터널 주소는 기본값 llm-test.opsora.dev, 포트 4100. 바꿀 때만 config.json 의 tunnel.hostname/localport
     (예전 패키지는 site.txt) 또는 인자로 덮어씀
  2) MoruDesk 가 없거나 같은 폴더의 MoruDesk-Setup*.exe 보다 오래됐으면 조용히 설치 (같거나 더 새 버전이면 넘어감).
     예전 MultiCode 만 있으면 설치해서 MoruDesk 로 옮김 (setup 이 없으면 예전 앱을 그대로 씀)
  3) cloudflared.exe 를 찾고, 없으면 공식 GitHub 릴리즈에서 받아 %LOCALAPPDATA%\MultiCode 에 둠
  4) cloudflared access login: 브라우저가 열리면 이메일 입력 → 메일로 온 1회용 번호 입력
  5) 터널을 최소화된 창으로 띄움 (그 창을 닫으면 연결이 끊김)
  6) http://127.0.0.1:<localport>/health/liveliness 로 연결 확인
  7) 이 게이트웨이로 설치된 적이 없거나 키·설정 파일의 주소가 다르면 install-opencode.ps1 실행 (config.json 에 apiKey 가 없으면 키 입력)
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
function Step($m) { $script:CurrentStep = $m; Write-Host "`n==> $m" -ForegroundColor Cyan }
function Ok($m)   { Write-Host "    $m" -ForegroundColor Green }
function Warn($m) { Write-Host "    $m" -ForegroundColor Yellow }

# 실패하면 MoruDesk 저장소의 GitHub 이슈 양식(버그 신고) 링크를 보여 준다. 공개 저장소라 오류 글의
# 키·주소·이메일·사용자 이름은 가리고, 어느 단계에서 멈췄는지와 앱 버전·Windows 버전을 채워 둔다.
$script:CurrentStep = ''
function Hide-Private([string]$t) {
  $t = $t -replace 'sk-[A-Za-z0-9_-]{6,}', 'sk-***'
  $t = $t -replace '(?i)\b(Authorization|Proxy-Authorization)(["'']?\s*[:=]\s*["'']?)((Basic|Bearer|Token|Digest)\s+)?[^\s"'',;]+', '$1$2$3***'
  $t = $t -replace '(?i)\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}', '$1 ***'
  $t = $t -replace '(?i)\b([A-Z0-9_-]*(KEY|TOKEN|SECRET|PASSWORD|PASSWD)[A-Z0-9_-]*)(["'']?\s*[:=]\s*["'']?)[^\s"'',;&]+', '$1$3***'
  $t = $t -replace '(?i)([?&](key|api[_-]?key|token|access[_-]?token|sig|signature|password|secret|code)=)[^&\s"''#]+', '$1***'
  $t = $t -replace '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '***@***'
  $t = $t -replace '(?i)\b(https?)://[^\s/"''<>)]+', '$1://***'
  $t = $t -replace '\b\d{1,3}(\.\d{1,3}){3}(:\d+)?\b', 'x.x.x.x'
  $t = $t -replace '(?i)\b([a-z0-9-]+\.)+(dev|com|net|org|io|ai|kr|co|app|cloud|local|internal|lan|corp)\b(:\d+)?', '***'
  # 공백이 든 이름(Hong Gildong)은 다음 폴더 구분자까지 가린다
  $t = $t -replace '(?i)([a-z]:\\Users\\)([^\\\r\n"'']+(?=\\)|[^\\\s"'']+)', '$1<user>'
  if ($env:USERNAME) { $t = $t -replace [regex]::Escape($env:USERNAME), '<user>' }
  return $t
}
function Show-IssueLink($err, [string]$kind) {
  $msg = Hide-Private "$($err.Exception.Message)"
  # GitHub 링크는 8 KB 안팎까지. 한글 1자는 인코딩하면 9바이트라 글자 수가 아니라 인코딩한 길이로 자른다
  if ([uri]::EscapeDataString($msg).Length -gt 5000) {
    while ([uri]::EscapeDataString($msg).Length -gt 5000) { $msg = $msg.Substring(0, [int]($msg.Length * 0.9)) }
    $msg += ' …'
  }
  $first = (($msg -split "`n")[0]).Trim()
  $app = Get-Item "$env:LOCALAPPDATA\Programs\MoruDesk\MoruDesk.exe" -ErrorAction SilentlyContinue
  $q = @{
    template = 'bug_report.yml'
    title    = "[$kind] " + $(if ($first.Length -gt 80) { $first.Substring(0, 80) + '…' } else { $first })
    error    = $msg
    step     = Hide-Private $script:CurrentStep
    version  = $(if ($app) { "MoruDesk v$($app.VersionInfo.ProductVersion)" } else { '앱 없음' })
    os       = "$((Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue).Caption) ($([Environment]::OSVersion.Version))"
  }
  $query = ($q.GetEnumerator() | ForEach-Object { $_.Key + '=' + [uri]::EscapeDataString("$($_.Value)") }) -join '&'
  Write-Host "`n문제가 계속되면 아래 주소를 브라우저로 열어 신고해 주세요 (GitHub 계정 필요)." -ForegroundColor Yellow
  Write-Host '공개 게시판이라 키·주소·사용자 이름은 가려서 채워 두었습니다. 올리기 전에 한 번 더 확인해 주세요.' -ForegroundColor Yellow
  Write-Host "https://github.com/sort-tech/MoruDesk/issues/new?$query"
}
trap { if (-not $script:InstallFailed) { Show-IssueLink $_ '연결' }; break }

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

# ---------------------------------------------------------------- 1. 접속 설정
Step '접속 설정'
$site = @{}
$configFile = Join-Path $ScriptDir 'config.json'
$siteFile = Join-Path $ScriptDir 'site.txt'
if (Test-Path -LiteralPath $configFile) {
  try { $json = Get-Content -LiteralPath $configFile -Raw -Encoding UTF8 | ConvertFrom-Json }
  catch { throw "config.json 을 읽지 못했습니다 (JSON 형식 확인): $($_.Exception.Message)" }
  # 보통은 비워 둔다 (기본 터널). 다른 터널을 쓸 때만 "tunnel": { "hostname": ..., "localport": ... }
  if ($json.tunnel) { $site['hostname'] = "$($json.tunnel.hostname)"; $site['localport'] = "$($json.tunnel.localport)" }
} elseif (Test-Path -LiteralPath $siteFile) {
  foreach ($line in Get-Content -LiteralPath $siteFile -Encoding UTF8) {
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
    if (-not (Test-Path -LiteralPath $d)) { continue }
    $exe = Get-ChildItem -LiteralPath $d -Filter *.exe -File |
           Where-Object { $_.Name -in 'MoruDesk.exe', 'MultiCode.exe' } |
           Select-Object -First 1
    if ($exe) { return $exe }
  }
  return $null
}
$found = Find-App
$setup = Get-ChildItem -LiteralPath $ScriptDir -Filter 'MoruDesk-Setup*.exe' -File | Sort-Object { [version]$(if ($_.BaseName -match '(\d+(\.\d+){1,3})') { $Matches[1] } else { '0.0' }) } | Select-Object -Last 1
# 깔린 MoruDesk 가 이 폴더의 setup 보다 오래됐으면 올린다 (install.cmd 와 같은 규칙, 더 새 버전이면 그대로 둔다).
function Get-Version($file) {
  $v = "$((Get-Item -LiteralPath $file).VersionInfo.ProductVersion)" -replace '[^0-9.].*$', ''
  $parts = @($v.Split('.') | Where-Object { $_ -ne '' }) + @('0', '0', '0', '0')
  try { [version](($parts[0..3]) -join '.') } catch { $null }
}
$older = $false
if ($found -and $setup -and $found.Name -eq 'MoruDesk.exe') {
  $have = Get-Version $found.FullName; $new = Get-Version $setup.FullName
  $older = $have -and $new -and $have -lt $new
}
if (-not $found -or $older -or ($found.Name -eq 'MultiCode.exe' -and $setup)) {
  if ($setup) {
    Step "앱 설치: $($setup.Name) (1분쯤 걸립니다)"
    if ($older) { Warn '열려 있는 MoruDesk 를 닫고 새 버전으로 바꿉니다.'; Get-Process MoruDesk, opencode-cli -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep -Seconds 2 }
    try { Start-Process $setup.FullName -ArgumentList '/S' -Wait }
    catch { throw "앱 설치를 시작하지 못했습니다. 'Windows의 PC 보호' 창이 나오면 '추가 정보 → 실행' 을 누르세요. ($($_.Exception.Message))" }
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
    # 로그인이 만료됐거나 서버가 내려갔던 동안 남은 우리 터널이면 닫고 새로 연결한다. 다른 프로그램은 건드리지 않는다.
    $owner = Get-NetTCPConnection -State Listen -LocalPort $LocalPort -ErrorAction SilentlyContinue |
             ForEach-Object { Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue } | Where-Object { $_.Name -eq 'cloudflared' }
    if ($owner) {
      Warn '응답이 없는 예전 터널을 닫고 다시 연결합니다.'
      $owner | Stop-Process -Force -ErrorAction SilentlyContinue
      for ($i = 0; $i -lt 10 -and (Test-PortInUse); $i++) { Start-Sleep -Milliseconds 500 }
    }
  }
  if (Test-PortInUse) {
    throw "이 PC 의 $LocalPort 포트를 다른 프로그램이 쓰고 있습니다. 작업 표시줄의 'MoruDesk tunnel' 창을 닫거나, config.json 의 tunnel 항목에 다른 localport 를 적으세요 (예: 4200)."
  }

  Step 'cloudflared 확인'
  $cfDir = Join-Path $env:LOCALAPPDATA 'MultiCode'
  # 프록시 차단 페이지나 끊긴 다운로드가 exe 이름으로 남으면 매번 실패하므로, 실행 파일(MZ, 1 MB 이상)만 쓴다
  function Test-Exe([string]$path) {
    try {
      $item = Get-Item -LiteralPath $path -ErrorAction Stop
      if ($item.Length -lt 1MB) { return $false }
      $fs = [IO.File]::OpenRead($item.FullName)
      try { return ($fs.ReadByte() -eq 0x4D -and $fs.ReadByte() -eq 0x5A) } finally { $fs.Close() }
    } catch { return $false }
  }
  $cf = $null
  foreach ($p in @((Join-Path $ScriptDir 'cloudflared.exe'), (Join-Path $cfDir 'cloudflared.exe'))) {
    if (Test-Path -LiteralPath $p) {
      if (Test-Exe $p) { $cf = $p; break }
      Warn "망가진 cloudflared.exe 는 건너뜁니다: $p"
      if ($p -like "$cfDir*") { Remove-Item -LiteralPath $p -Force -ErrorAction SilentlyContinue }
    }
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
    $tmp = "$cf.download"
    try {
      Invoke-WebRequest -UseBasicParsing $url -OutFile $tmp
      if (-not (Test-Exe $tmp)) { throw '받은 파일이 실행 파일이 아닙니다 (회사 프록시가 막았을 수 있음).' }
      Move-Item -LiteralPath $tmp $cf -Force
    } catch {
      Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
      throw "cloudflared 를 내려받지 못했습니다: $($_.Exception.Message) 위 주소의 파일을 직접 받아 이 폴더에 cloudflared.exe 로 두고 다시 실행하세요."
    }
  }
  Ok "사용: $cf"

  Step '로그인 (이메일 1회용 번호)'
  Write-Host '    브라우저가 열리면: 등록된 이메일 입력 → 메일로 온 번호 입력 → 이 창으로 돌아오세요.'
  & $cf access login "https://$Hostname" | Out-Null
  if ($LASTEXITCODE -ne 0) {
    $c = New-Object Net.Sockets.TcpClient
    try { $online = $c.ConnectAsync($Hostname, 443).Wait(5000) } catch { $online = $false } finally { $c.Close() }
    if (-not $online) { throw "인터넷에 연결되지 않았거나 회사 방화벽이 $Hostname 접속을 막고 있습니다. 인터넷 연결을 확인한 뒤 다시 실행하세요." }
    throw '로그인을 마치지 못했습니다. connect.cmd 를 다시 실행해 등록된 이메일과 메일로 온 번호를 입력하세요. 번호가 오지 않으면 관리자에게 이메일 등록을 요청하세요.'
  }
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
  if (-not $ok -and -not (Test-PortInUse)) { throw '터널이 열리지 않았거나 바로 닫혔습니다. 백신이 cloudflared.exe 를 막았는지 확인하고 connect.cmd 를 다시 실행하세요.' }
  if (-not $ok) {
    throw '터널은 열렸지만 게이트웨이가 응답하지 않습니다. 관리자에게 서버(4100) 상태 확인을 요청하세요.'
  }
  Ok "연결됨 (작업 표시줄에 최소화된 'MoruDesk tunnel' 창이 있습니다)"
}

# ---------------------------------------------------------------- 7. 처음이면 설치
$savedUrl = [Environment]::GetEnvironmentVariable('LITELLM_BASE_URL', 'User')
$savedKey = [Environment]::GetEnvironmentVariable('LITELLM_API_KEY', 'User')
$installed = $savedKey -and $savedUrl -and ($savedUrl.TrimEnd('/') -eq $GatewayUrl)
$why = '처음 연결: 설치를 시작합니다'
if ($installed) {
  # 주소가 같아도 관리자가 키를 바꿔 새 config.json 을 줬거나, 설정 파일이 없거나 게이트웨이 항목이 없으면 다시 설치한다.
  $siteKey = if ($json -and $json.apiKey -and "$($json.apiKey)" -notmatch '^sk-\.\.\.$') { "$($json.apiKey)" } else { '' }
  $openCodeJson = Join-Path $env:USERPROFILE '.config\opencode\opencode.json'
  $hasGateway = (Test-Path -LiteralPath $openCodeJson) -and ((Get-Content -LiteralPath $openCodeJson -Raw -Encoding UTF8) -match ('"baseURL"\s*:\s*"' + [regex]::Escape("$GatewayUrl/v1") + '"'))
  if ($siteKey -and $siteKey -cne $savedKey) { $installed = $false; $why = 'config.json 의 키가 바뀌어 다시 설정합니다' }
  elseif (-not $hasGateway) { $installed = $false; $why = '설정 파일의 게이트웨이 주소가 이 연결과 달라 다시 설정합니다' }
}
if (-not $installed -and -not $NoInstall) {
  Step $why
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $ScriptDir 'install-opencode.ps1') -GatewayUrl $GatewayUrl
  # install-opencode.ps1 이 이미 신고 링크를 보여 줬으므로 여기서는 다시 보이지 않는다.
  if ($LASTEXITCODE -ne 0) { $script:InstallFailed = $true; throw '설치에 실패했습니다. 위 메시지를 확인하세요.' }
  # 아래에서 띄우는 앱이 이 창의 예전 값이 아니라 방금 저장한 키와 주소를 받게 한다.
  foreach ($n in 'LITELLM_API_KEY', 'LITELLM_BASE_URL') { Set-Item "env:$n" ([Environment]::GetEnvironmentVariable($n, 'User')) }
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
