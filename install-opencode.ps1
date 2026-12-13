<#
.SYNOPSIS
  OpenCode 설치 + 사내 LiteLLM 게이트웨이 연결을 한 번에 처리합니다.

.DESCRIPTION
  1) OpenCode 가 없으면 설치 (npm 의 opencode-ai 패키지)
  2) API 키를 사용자 환경변수 LITELLM_API_KEY 로 등록 (설정 파일에는 키를 적지 않음)
  3) 게이트웨이에서 채팅용 모델 목록을 읽어 %USERPROFILE%\.config\opencode\opencode.json 에 공급자 등록
     (기존 파일이 있으면 .bak-날짜 로 백업 후 litellm 공급자 부분만 갱신)
  4) config 폴더(지침/명령/스킬/MCP)를 전역 설정 폴더로 복사, 휴대용 파이썬(install-python.ps1) 설치
  5) OpenCode 백그라운드 서버 재시작 후 테스트 호출

  게이트웨이 주소와 키는 인자 → 같은 폴더의 config.json(gateway, apiKey) → 저장된 키 → 입력 순서로 정합니다.
  config.json 에는 기관에 맞춘 값도 넣을 수 있습니다 (없으면 기본값):
    defaultModel, smallModel  -DefaultModel, -SmallModel 과 같음
    compactionBuffer          대화를 요약하기 전에 비워 둘 토큰 수. 게이트웨이가 문맥 길이를 알려 주지 않으면 앱은
                              20만으로 보므로, 서버 한도가 6만4천이면 150000 (5만에서 요약)
    contextLimit              서버의 실제 문맥 길이(토큰, 예: 65536). 모델마다 적어 두어, 게이트웨이가 모델의 원래
                              길이(예: 131072)를 알려 줘도 서버 한도 안에서 요약한다
    browser                   브라우저 제어(install-browser.ps1). true 면 묻지 않고 설치, false 면 묻지도 설치하지도 않음.
                              없으면 install.cmd 가 설치할지 묻는다

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\install-opencode.ps1
  powershell -ExecutionPolicy Bypass -File .\install-opencode.ps1 -ApiKey sk-xxxx -SkipTest
#>
[CmdletBinding()]
param(
  [string]$GatewayUrl   = 'http://192.168.0.3:4000',
  [string]$ApiKey       = '',
  [string]$ProviderId   = 'litellm',
  [string]$ProviderName = '',   # 비우면 화면에 모델명만 표시
  [string]$DefaultModel = 'gpt-oss',  # 이름이 정확히 같거나, 이 글자가 들어간 첫 채팅 모델 (gb-gpt-oss, sy-gpt-oss-120b 등)
  [string]$SmallModel   = 'gemma',    # 위와 같은 방식. 없으면 목록의 첫 모델
  [string]$ModelPrefix  = 'gb',       # 같은 이름이 여러 개면(gb-gpt-oss, sy-gpt-oss) 이 앞글자의 모델을 먼저 고른다 (gb = 일반)
  [switch]$SkipInstall,
  [switch]$SkipTest,
  [switch]$SkipPython,
  [string]$PythonZip    = '',   # 비우면 이 폴더의 multicode-python-win64.zip, 없으면 GitHub 릴리즈에서 받음
  [switch]$NoAutoUpdate,
  [switch]$InstallApp,   # 같은 폴더의 MoruDesk-Setup*.exe 로 앱을 조용히 설치·업데이트 (install.cmd). 더 새 버전이 깔려 있으면 건너뜀
  [switch]$Browser,      # 브라우저 제어(크롬·Edge)도 묻지 않고 설치
  [switch]$Launch        # 끝나면 MoruDesk 앱 실행 (install.cmd)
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
trap { Show-IssueLink $_ '설치'; break }

$ConfigDir  = Join-Path $env:USERPROFILE '.config\opencode'
$ConfigFile = Join-Path $ConfigDir 'opencode.json'
$ScriptDir  = Split-Path -Parent $MyInvocation.MyCommand.Path

# 같은 폴더의 config.json: { "gateway": "http://...:4100", "apiKey": "sk-..." }. 인자로 준 값이 먼저다.
$CompactionBuffer = 0
$ContextLimit = 0
$BrowserChoice = if ($Browser) { $true } else { $null }
$siteConfig = Join-Path $ScriptDir 'config.json'
if (Test-Path -LiteralPath $siteConfig) {
  try { $site = Get-Content -LiteralPath $siteConfig -Raw -Encoding UTF8 | ConvertFrom-Json }
  catch { throw "config.json 을 읽지 못했습니다 (JSON 형식 확인): $($_.Exception.Message)" }
  if (-not $PSBoundParameters.ContainsKey('GatewayUrl') -and $site.gateway) { $GatewayUrl = "$($site.gateway)" }
  if (-not $ApiKey -and $site.apiKey -and "$($site.apiKey)" -notmatch '^sk-\.\.\.$') { $ApiKey = "$($site.apiKey)"; $keyFromFile = $true }
  if (-not $PSBoundParameters.ContainsKey('DefaultModel') -and $site.defaultModel) { $DefaultModel = "$($site.defaultModel)" }
  if (-not $PSBoundParameters.ContainsKey('SmallModel') -and $site.smallModel) { $SmallModel = "$($site.smallModel)" }
  if ($null -eq $BrowserChoice -and $site.browser -is [bool]) { $BrowserChoice = $site.browser }
  if ($site.compactionBuffer) {
    if (-not [int]::TryParse("$($site.compactionBuffer)", [ref]$CompactionBuffer) -or $CompactionBuffer -le 0) {
      throw "config.json 의 compactionBuffer 는 숫자여야 합니다 (예: 150000)."
    }
  }
  if ($site.contextLimit) {
    if (-not [int]::TryParse("$($site.contextLimit)", [ref]$ContextLimit) -or $ContextLimit -lt 8192) {
      throw "config.json 의 contextLimit 은 8192 이상의 숫자여야 합니다 (예: 65536)."
    }
  }
}

$GatewayUrl = $GatewayUrl.Trim().TrimEnd('/') -replace '/v1$', ''   # 앱 설정 화면처럼 /v1 이 붙은 주소도 받는다
$BaseUrl    = "$GatewayUrl/v1"

function Find-App {
  # MoruDesk 는 Programs\MoruDesk, 예전 MultiCode 1.0.x 는 Programs\ai.opencode.desktop (공식 OpenCode 와 같은 폴더라 exe 이름으로 구분)
  foreach ($d in @("$env:LOCALAPPDATA\Programs\MoruDesk", "$env:LOCALAPPDATA\Programs\ai.opencode.desktop", "$env:LOCALAPPDATA\Programs\MultiCode")) {
    if (-not (Test-Path -LiteralPath $d)) { continue }
    $exe = Get-ChildItem -LiteralPath $d -Filter *.exe -File | Where-Object { $_.Name -in 'MoruDesk.exe', 'MultiCode.exe' } | Select-Object -First 1
    if ($exe) { return $exe }
  }
  return $null
}

# ---------------------------------------------------------------- 0. 앱 설치 (install.cmd, 옆에 setup 이 있을 때만)
# 이미 깔려 있어도 이 폴더의 버전으로 다시 설치한다 (업데이트·복구). 깔린 MoruDesk 가 더 새 버전이면 낮추지 않는다.
# 예전 MultiCode 만 있으면 늘 설치한다 (설치 파일이 예전 앱을 지우고 설정을 옮긴다).
$setup = Get-ChildItem -LiteralPath $ScriptDir -Filter 'MoruDesk-Setup*.exe' -File -ErrorAction SilentlyContinue |
         Sort-Object { [version]$(if ($_.BaseName -match '(\d+(\.\d+){1,3})') { $Matches[1] } else { '0.0' }) } | Select-Object -Last 1
function Get-Version($file) {
  # setup 은 1.0.3, 깔린 앱은 1.0.3.0 처럼 자릿수가 달라 네 자리로 맞춰 비교한다.
  $v = "$((Get-Item -LiteralPath $file).VersionInfo.ProductVersion)" -replace '[^0-9.].*$', ''
  $parts = @($v.Split('.') | Where-Object { $_ -ne '' }) + @('0', '0', '0', '0')
  try { [version](($parts[0..3]) -join '.') } catch { $null }
}
$installed = Find-App
$skipSetup = $false
if ($InstallApp -and $setup -and $installed -and $installed.Name -eq 'MoruDesk.exe') {
  $have = Get-Version $installed.FullName
  $new  = Get-Version $setup.FullName
  if ($have -and $new -and $have -gt $new) {
    Step '앱 설치'
    Ok "더 새 버전($have)이 깔려 있어 $($setup.Name) 설치는 건너뜁니다"
    $skipSetup = $true
  }
}
if ($InstallApp -and $setup -and -not $skipSetup) {
  Step "앱 설치: $($setup.Name) (1분쯤 걸립니다)"
  Get-Process MoruDesk, MultiCode, opencode-cli -ErrorAction SilentlyContinue | Stop-Process -Force   # 실행 중이면 설치가 파일을 못 바꾼다
  Start-Sleep -Seconds 2
  Unblock-File -LiteralPath $setup.FullName -ErrorAction SilentlyContinue   # 받은 zip 에서 나온 파일이면 경고가 또 뜬다
  Start-Process $setup.FullName -ArgumentList '/S' -Wait
  if (-not (Find-App)) { throw '앱 설치가 끝나지 않았습니다. MoruDesk-Setup 파일을 직접 실행해 설치한 뒤 다시 하세요.' }
  Ok '앱 설치 완료'
}

# ---------------------------------------------------------------- 1. 게이트웨이 확인
Step "게이트웨이 확인: $GatewayUrl"
try {
  Invoke-WebRequest -UseBasicParsing -TimeoutSec 10 "$GatewayUrl/health/liveliness" | Out-Null
  Ok '응답 정상'
} catch {
  throw "게이트웨이에 연결할 수 없습니다 ($GatewayUrl). 사내망이면 네트워크를, 외부라면 connect.cmd 로 연결했는지 확인하세요."
}

# ---------------------------------------------------------------- 2. API 키
Step 'API 키'
$keySaved = $false
if ($ApiKey) {
  Ok $(if ($keyFromFile) { 'config.json 의 키 사용' } else { '인자로 받은 키 사용' })
} else {
  # 저장된 키는 같은 게이트웨이에 다시 설치할 때만 재사용 (주소가 바뀌면 새 키를 받음)
  $savedKey = [Environment]::GetEnvironmentVariable('LITELLM_API_KEY', 'User')
  $savedUrl = [Environment]::GetEnvironmentVariable('LITELLM_BASE_URL', 'User')
  if ($savedUrl) { $savedUrl = $savedUrl.TrimEnd('/') }
  if ($savedKey -and $savedUrl -eq $GatewayUrl) {
    $ApiKey = $savedKey; $keySaved = $true
    Ok "기존 LITELLM_API_KEY 사용 (같은 게이트웨이: $GatewayUrl)"
  } elseif ($savedKey) {
    $prev = if ($savedUrl) { $savedUrl } else { '기록 없음' }
    Warn "저장된 키는 다른 게이트웨이($prev)용이라 새 키를 입력받습니다."
  }
}
function Read-ApiKey {
  $sec = Read-Host '관리자에게 받은 API 키(sk-...)를 붙여 넣고 Enter (키는 화면에 안 보입니다)' -AsSecureString
  [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)).Trim()
}
$typed = 0
if (-not $ApiKey) { $ApiKey = Read-ApiKey; $typed = 1 }
while ($true) {
  if (-not $ApiKey) { throw 'API 키가 없습니다.' }
  $headers = @{ Authorization = "Bearer $ApiKey" }
  try {
    $models = (Invoke-RestMethod -TimeoutSec 15 -Headers $headers "$BaseUrl/models").data.id
    break
  } catch {
    # 키 문제는 401/403 뿐이다. 서버 오류나 시간 초과를 키 탓으로 알리면 새 키를 받아도 해결되지 않는다.
    $status = 0
    try { $status = [int]$_.Exception.Response.StatusCode } catch { }
    if ($status -notin 401, 403) {
      $what = if ($status) { "서버 오류 $status" } else { "$($_.Exception.Message)" }
      throw "게이트웨이가 모델 목록을 주지 않았습니다 ($what). 키 문제가 아닙니다. 잠시 뒤 다시 실행하고, 계속되면 관리자에게 서버 확인을 요청하세요."
    }
  }
  # 저장된 키가 막혔으면 여기서 새 키를 받는다. 그냥 멈추면 다시 실행해도 같은 키로 또 멈춘다.
  if ($keySaved) { Warn '저장된 키를 게이트웨이가 받아 주지 않습니다. 새 키를 넣어 주세요.'; $keySaved = $false }
  elseif ($typed -gt 0 -and $typed -lt 3) { Warn '키 인증에 실패했습니다. 키를 다시 붙여 넣어 주세요.' }
  else { throw '키 인증에 실패했습니다. 키를 다시 확인하거나 관리자에게 새 키를 요청하세요.' }
  $ApiKey = Read-ApiKey; $typed++
}

# 이미지/영상 등 채팅이 아닌 모델은 제외 (model/info 를 볼 수 없으면 전부 사용)
$chatModels = @($models)
try {
  $info = (Invoke-RestMethod -TimeoutSec 15 -Headers $headers "$BaseUrl/model/info").data
  $nonChat = $info | Where-Object { $_.model_info.mode -and $_.model_info.mode -notin @('chat','completion','responses') } |
             ForEach-Object { $_.model_name }
  $chatModels = @($models | Where-Object { $_ -notin $nonChat })
} catch { Warn '모델 상세 정보를 읽지 못해 전체 모델을 등록합니다.' }
if ($chatModels.Count -eq 0) { throw '이 키로 쓸 수 있는 채팅 모델이 없습니다.' }
Ok ("사용할 모델: " + ($chatModels -join ', '))

[Environment]::SetEnvironmentVariable('LITELLM_API_KEY', $ApiKey, 'User')
$env:LITELLM_API_KEY = $ApiKey
[Environment]::SetEnvironmentVariable('LITELLM_BASE_URL', $GatewayUrl, 'User')
$env:LITELLM_BASE_URL = $GatewayUrl
Ok '사용자 환경변수 LITELLM_API_KEY, LITELLM_BASE_URL 등록 (이미지/영상 도구도 사용)'

# ---------------------------------------------------------------- 3. OpenCode 설치
Step 'OpenCode CLI 확인'
# opencode.json 은 앱처럼 주석(// ..., /* ... */)과 끝의 쉼표를 허용해서 읽는다. ConvertFrom-Json 은 둘 다 못 읽는다.
# 문자열 안의 내용(주소의 //, "[1, ]" 같은 글)은 건드리지 않는다. 주석이 있었으면 $script:JsonHadComments 가 참.
function Remove-JsonComments([string]$text) {
  $script:JsonHadComments = $false
  $sb = New-Object Text.StringBuilder $text.Length
  $i = 0; $n = $text.Length
  # 주석과 공백을 건너뛴 다음 글자의 위치
  $skip = {
    param($j)
    while ($j -lt $n) {
      if ([char]::IsWhiteSpace($text[$j])) { $j++; continue }
      if ($text[$j] -eq '/' -and $j + 1 -lt $n -and $text[$j + 1] -eq '/') { while ($j -lt $n -and $text[$j] -ne "`n") { $j++ }; continue }
      if ($text[$j] -eq '/' -and $j + 1 -lt $n -and $text[$j + 1] -eq '*') { $e = $text.IndexOf('*/', $j + 2); $j = if ($e -lt 0) { $n } else { $e + 2 }; continue }
      break
    }
    $j
  }
  while ($i -lt $n) {
    $c = $text[$i]
    if ($c -eq '"') {
      # 문자열은 닫는 따옴표까지 그대로 옮긴다
      $j = $i + 1
      while ($j -lt $n -and $text[$j] -ne '"') { if ($text[$j] -eq '\') { $j++ }; $j++ }
      [void]$sb.Append($text, $i, [Math]::Min($j + 1, $n) - $i)
      $i = $j + 1; continue
    }
    if ($c -eq '/' -and $i + 1 -lt $n -and ($text[$i + 1] -eq '/' -or $text[$i + 1] -eq '*')) {
      $script:JsonHadComments = $true
      $j = & $skip $i
      [void]$sb.Append(' ')
      $i = $j; continue
    }
    if ($c -eq ',') {
      $j = & $skip ($i + 1)
      if ($j -lt $n -and ($text[$j] -eq '}' -or $text[$j] -eq ']')) { $i++; continue }   # 끝 쉼표
    }
    [void]$sb.Append($c); $i++
  }
  $sb.ToString()
}

# 읽지 못하면(형식이 깨짐) $null. 원본은 호출한 쪽이 백업한다.
function Read-OpenCodeConfig([string]$path) {
  $text = Get-Content -LiteralPath $path -Raw -Encoding UTF8
  if (-not "$text".Trim()) { return [pscustomobject]@{} }
  $clean = Remove-JsonComments $text
  try { return ($clean | ConvertFrom-Json -ErrorAction Stop) } catch { }
  # Windows PowerShell 은 대소문자만 다른 이름(Path 와 PATH 등)이 있는 JSON 도 못 읽는다. 그건 깨진 파일이 아니므로
  # 새 설정으로 바꾸지 않고 멈춘다.
  try {
    Add-Type -AssemblyName System.Web.Extensions
    $js = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $js.MaxJsonLength = [int]::MaxValue
    $null = $js.DeserializeObject($clean)
  } catch { return $null }
  throw "설정 파일에 대소문자만 다른 이름이 같은 곳에 있어 읽을 수 없습니다 (예: Path 와 PATH). 하나로 합친 뒤 다시 실행하세요. 파일은 바꾸지 않았습니다: $path"
}

function Find-OpenCode {
  # 공식 OpenCode(npm)가 같이 깔린 PC 에서도 MoruDesk 의 CLI 로 서버를 다시 켜고 시험한다.
  $own = "$env:LOCALAPPDATA\Programs\MoruDesk\resources\opencode-cli.exe"
  if (Test-Path -LiteralPath $own) { return $own }
  $c = Get-Command opencode -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  foreach ($p in @(
      "$env:LOCALAPPDATA\Programs\ai.opencode.desktop\resources\opencode-cli.exe",
      "$env:APPDATA\npm\opencode.cmd",
      "$env:USERPROFILE\.opencode\bin\opencode.exe")) {
    if (Test-Path -LiteralPath $p) { return $p }
  }
  return $null
}
$cli = Find-OpenCode
if ($cli) {
  Ok "이미 설치됨: $cli"
} elseif ($SkipInstall) {
  Warn '설치 건너뜀 (-SkipInstall)'
} elseif (Get-Command npm -ErrorAction SilentlyContinue) {
  Write-Host '    npm install -g opencode-ai ...'
  & npm install -g opencode-ai
  if ($LASTEXITCODE -ne 0) { throw 'npm 설치에 실패했습니다.' }
  $cli = Find-OpenCode
  Ok "설치 완료: $cli"
} else {
  Warn 'OpenCode 가 없습니다. https://opencode.ai 에서 데스크톱 앱을 설치하세요. (설정은 지금 끝나므로 앱만 설치하면 바로 쓸 수 있습니다)'
}

# ---------------------------------------------------------------- 4. opencode.json
Step "설정 파일: $ConfigFile"
New-Item -ItemType Directory -Force $ConfigDir | Out-Null

$modelsObj = [ordered]@{}
foreach ($m in $chatModels) {
  $modelsObj[$m] = [ordered]@{ name = $m; tool_call = $true }
  if ($ContextLimit -gt 0) { $modelsObj[$m].limit = [ordered]@{ context = $ContextLimit; output = [Math]::Min(16000, [int]($ContextLimit / 4)) } }
}
$provider = [ordered]@{
  npm     = '@ai-sdk/openai-compatible'
  name    = $ProviderName
  options = [ordered]@{ baseURL = $BaseUrl; apiKey = '{env:LITELLM_API_KEY}' }
  models  = $modelsObj
}

if (Test-Path -LiteralPath $ConfigFile) {
  $backup = "$ConfigFile.bak-" + (Get-Date -Format 'yyyyMMdd-HHmmss')
  Copy-Item -LiteralPath $ConfigFile -Destination $backup
  Ok "기존 설정 백업: $backup"
  $cfg = Read-OpenCodeConfig $ConfigFile
  if ($null -eq $cfg) {
    # 깨진 파일 그대로는 앱이 모델을 못 찾아 "Model unavailable" 만 보인다. 새 설정으로 시작하고 원본은 백업에 둔다.
    Warn "기존 설정 파일의 형식이 잘못되어 읽을 수 없습니다. 새 설정으로 바꿉니다."
    Warn "직접 넣었던 다른 설정이 있었다면 백업 파일에서 옮겨 주세요: $backup"
    $cfg = [pscustomobject]@{ '$schema' = 'https://opencode.ai/config.json' }
  } elseif ($script:JsonHadComments) {
    Warn "기존 설정 파일의 주석은 새 파일에 남지 않습니다 (백업 파일에 있습니다)."
  }
} else {
  $cfg = [pscustomobject]@{ '$schema' = 'https://opencode.ai/config.json' }
}
if (-not $cfg.PSObject.Properties['provider']) { $cfg | Add-Member provider ([pscustomobject]@{}) }
if ($cfg.provider.PSObject.Properties[$ProviderId]) { $cfg.provider.PSObject.Properties.Remove($ProviderId) }
$cfg.provider | Add-Member $ProviderId ([pscustomobject]$provider)
# 앱의 설정 화면은 새 형식(providers.<id>)에 쓸 수 있다. 같은 id 가 두 형식에 다 있으면 앱은 새 형식 항목만 쓰고
# 위에서 쓴 항목(주소·키·모델 목록)은 통째로 무시한다. 그러면 터널 주소가 안 먹고 "Model unavailable" 이 나므로,
# 위 항목이 전부를 담고 있으니 새 형식 항목은 지운다 (원래 파일은 위에서 백업했다).
if ($cfg.PSObject.Properties['providers'] -and $cfg.providers.PSObject.Properties[$ProviderId]) {
  $cfg.providers.PSObject.Properties.Remove($ProviderId)
  if (-not @($cfg.providers.PSObject.Properties).Count) { $cfg.PSObject.Properties.Remove('providers') }
  Ok "앱 설정 화면에서 넣은 $ProviderId 설정은 이 설정으로 바꿨습니다"
}

# 기본/보조 모델: 이름이 정확히 같으면 그것, 아니면 이름에 그 글자가 들어간 모델(대소문자 무시), 없으면 첫 모델.
# 게이트웨이 모델 이름의 앞뒤(gb-, sy-, -120b 등)가 바뀌어도 gpt-oss 가 기본으로 잡힌다.
# 같은 모델이 여러 앞글자로 있으면(gb-gpt-oss, sy-gpt-oss) -ModelPrefix(기본 gb, 일반)의 것을 고른다.
$general = { param($list) @(@($list | Where-Object { $_ -like "$ModelPrefix-*" }) + @($list | Where-Object { $_ -notlike "$ModelPrefix-*" })) }
$pick = {
  param($want)
  if ($chatModels -contains $want) { return $want }
  $hit = @(& $general @($chatModels | Where-Object { $_ -like "*$want*" } | Sort-Object))
  if ($hit.Count -gt 0) { return $hit[0] }
  return @(& $general $chatModels)[0]
}
# 이미지·영상·음성 생성 MCP 서버(media)는 파이썬이 준비된 뒤 5-2 에서 등록한다.

# OpenCode 기본 제공(Free/Zen 등) 모델은 숨기고 게이트웨이 모델만 표시
$cfg | Add-Member enabled_providers @($ProviderId) -Force
$cfg | Add-Member model       ("$ProviderId/" + (& $pick $DefaultModel)) -Force
$cfg | Add-Member small_model ("$ProviderId/" + (& $pick $SmallModel))   -Force

if ($CompactionBuffer -gt 0) {
  # compaction 의 다른 값(auto 등)은 그대로 둔다.
  if (-not ($cfg.compaction -is [pscustomobject])) { $cfg | Add-Member compaction ([pscustomobject]@{}) -Force }
  $cfg.compaction | Add-Member buffer $CompactionBuffer -Force
  Ok "대화 요약 여유: $CompactionBuffer 토큰"
}

if ($ContextLimit -gt 0) { Ok "모델 문맥 길이: $ContextLimit 토큰" }
if (-not @($chatModels | Where-Object { $_ -like "*$DefaultModel*" }).Count) {
  Warn "이 키의 모델 목록에 '$DefaultModel' 이 없어 다른 모델을 기본으로 잡았습니다. 관리자에게 키의 모델 권한을 확인해 달라고 하세요."
}

$json = $cfg | ConvertTo-Json -Depth 20
[IO.File]::WriteAllText($ConfigFile, $json, (New-Object Text.UTF8Encoding $false))
Ok "기본 모델 $($cfg.model), 보조 모델 $($cfg.small_model)"

# ---------------------------------------------------------------- 5. 공통 지침/에이전트/명령 배포
# MoruDesk 앱이 config 를 관리하는 PC(.multicode-config.json 이 있음)는 앱이 켜질 때 넣고 앱 업데이트로 갱신한다.
# 여기서 덮어쓰면 앱이 그 파일을 사용자가 고친 것으로 보고 다시는 갱신하지 않으므로 건너뛴다.
$appManaged = Test-Path -LiteralPath (Join-Path $ConfigDir '.multicode-config.json')
$extra = Join-Path $ScriptDir 'config'
if ($appManaged) {
  Step '공통 지침/에이전트/명령'
  Ok 'MoruDesk 앱이 관리합니다 (앱이 켜질 때 넣고 앱 업데이트로 갱신)'
} elseif (Test-Path -LiteralPath $extra) {
  Step '공통 지침/에이전트/명령 복사'
  foreach ($item in Get-ChildItem -LiteralPath $extra) {
    Copy-Item -LiteralPath $item.FullName -Destination $ConfigDir -Recurse -Force
    Ok $item.Name
  }
}

# ---------------------------------------------------------------- 5-0. 설정 묶음 자동 업데이트 (GitHub 릴리즈)
# MoruDesk 앱이 설치된 PC 는 앱이 config 와 파이썬을 넣고 앱 업데이트로 갱신한다. 매일 작업은 할 일이 없으므로
# 등록하지 않고, 예전 설치가 남긴 작업은 지운다. (앱 없이 CLI 만 쓰는 PC 에서만 등록)
$appBundle = Get-ChildItem (Join-Path $env:LOCALAPPDATA 'Programs\*\resources\config\AGENTS.md') -ErrorAction SilentlyContinue | Select-Object -First 1
$updater = Join-Path $ScriptDir 'update-config.ps1'
if ($appBundle -or $appManaged) {
  # 작업이 없으면 schtasks 가 오류 글을 내므로, 그 글 때문에 설치가 멈추지 않게 Continue 로 부른다.
  & { $ErrorActionPreference = 'Continue'; & schtasks /Query /TN 'MultiCode-ConfigUpdate' 2>&1 | Out-Null }
  if ($LASTEXITCODE -eq 0) {
    Step '설정 자동 업데이트'
    & { $ErrorActionPreference = 'Continue'; & schtasks /Delete /F /TN 'MultiCode-ConfigUpdate' 2>&1 | Out-Null }
    Ok 'MoruDesk 앱이 업데이트하므로 예전 매일 작업(MultiCode-ConfigUpdate)을 지웠습니다'
  }
} elseif (-not $NoAutoUpdate -and (Test-Path -LiteralPath $updater)) {
  Step '설정 자동 업데이트 등록 (매일 1회)'
  $dst = Join-Path $ConfigDir 'update-config.ps1'
  Copy-Item -LiteralPath $updater -Destination $dst -Force
  # Windows PowerShell 은 공백이 있는 인수를 따옴표로 감싸기만 하고 안의 따옴표는 그대로 넘긴다. 사용자 폴더에
  # 공백이 있으면(C:\Users\Hong Gildong) schtasks 가 /TR 을 잘못 나누므로, 안의 따옴표는 \" 로 넘긴다.
  $tr = "powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \`"$dst\`""
  & { $ErrorActionPreference = 'Continue'; & schtasks /Create /F /SC DAILY /ST 09:00 /TN 'MultiCode-ConfigUpdate' /TR $tr 2>&1 | Out-Null }
  if ($LASTEXITCODE -eq 0) { Ok '작업 스케줄러에 MultiCode-ConfigUpdate 등록' } else { Warn '작업 스케줄러 등록 실패 (수동 업데이트: update-config.ps1 실행)' }
}

# ---------------------------------------------------------------- 5-1. 휴대용 파이썬 (문서·데이터 스킬용)
$pyInstaller = Join-Path $ScriptDir 'install-python.ps1'
if (-not $SkipPython -and -not $appBundle -and (Test-Path -LiteralPath $pyInstaller)) {   # 앱이 있으면 앱의 파이썬을 쓴다
  Step '휴대용 파이썬 (워드/엑셀/파워포인트/PDF/데이터 분석)'
  Copy-Item -LiteralPath $pyInstaller -Destination (Join-Path $ConfigDir 'install-python.ps1') -Force   # 자동 업데이트가 사용
  try { & $pyInstaller -Zip $PythonZip }
  catch { Warn ("파이썬 설치 실패: " + $_.Exception.Message + "  (나중에 install-python.ps1 만 다시 실행해도 됩니다)") }
}

# ---------------------------------------------------------------- 5-2. 이미지·영상·음성 도구(media) 등록
# config\mcp\media-mcp.py 를 실제로 있는 파이썬으로 실행한다: 휴대용 → 앱에 들어 있는 것 → PC 의 python.
# 앱이 관리하는 PC 는 앱이 켜질 때 앱의 파이썬으로 등록하므로 실행 명령은 두고, 게이트웨이 주소·키만 맞춘다.
# 사용자가 직접 만든 media 항목(media-mcp.ps1/py 가 아닌 것)은 건드리지 않는다.
$mcpScript = Join-Path $ConfigDir 'mcp\media-mcp.py'
$cfg = Read-OpenCodeConfig $ConfigFile
$old = if ($cfg.PSObject.Properties['mcp'] -and $cfg.mcp.PSObject.Properties['media']) { $cfg.mcp.media } else { $null }
$ours = $old -and (@($old.command) -match 'media-mcp\.(ps1|py)$').Count -gt 0

# 게이트웨이를 바꾸면(connect.cmd 의 터널 ↔ 사내망) media 도구도 같은 곳으로 보낸다.
# 앱이 채운 다른 값(모델 이름 등)은 두고, 예전 게이트웨이의 키(LITELLM_MEDIA_KEY)는 지워서
# 앱이 저장된 키로 다시 채우거나 도구가 LITELLM_API_KEY 환경변수를 쓰게 한다. 키는 설정 파일에 적지 않는다.
function Set-MediaGateway($envObj) {
  $envObj | Add-Member PYTHONUTF8 '1' -Force
  $envObj | Add-Member LITELLM_BASE_URL $GatewayUrl -Force
  if ($envObj.PSObject.Properties['LITELLM_MEDIA_KEY'] -and $envObj.LITELLM_MEDIA_KEY -ne $ApiKey) {
    $envObj.PSObject.Properties.Remove('LITELLM_MEDIA_KEY')
  }
}

if ($appManaged) {
  if ($ours) {
    Step '이미지·영상·음성 도구의 게이트웨이 맞추기'
    if (-not $old.environment) { $old | Add-Member environment ([pscustomobject]@{}) -Force }
    Set-MediaGateway $old.environment
    [IO.File]::WriteAllText($ConfigFile, ($cfg | ConvertTo-Json -Depth 20), (New-Object Text.UTF8Encoding $false))
    Ok "media 도구 게이트웨이: $GatewayUrl"
  }
} elseif (Test-Path -LiteralPath $mcpScript) {
  Step '이미지·영상·음성 도구 등록'
  $mcpPython = @(
    (Join-Path $env:LOCALAPPDATA 'MultiCode\python\python.exe'),
    "$env:LOCALAPPDATA\Programs\MoruDesk\resources\python\python.exe",
    (Get-ChildItem (Join-Path $env:LOCALAPPDATA 'Programs\*\resources\python\python.exe') -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName)
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
  if (-not $mcpPython) { $mcpPython = (Get-Command python -ErrorAction SilentlyContinue | Select-Object -First 1).Source }
  if (-not $mcpPython) {
    Warn '파이썬이 없어 이미지·영상·음성 도구를 등록하지 못했습니다. 파이썬을 설치한 뒤 install.cmd 를 다시 실행하세요.'
  } elseif ($old -and -not $ours) {
    Ok '직접 설정한 media 도구가 있어 그대로 둡니다'
  } else {
    if (-not $cfg.PSObject.Properties['mcp']) { $cfg | Add-Member mcp ([pscustomobject]@{}) }
    $mcpEnv = if ($old -and $old.environment) { $old.environment } else { [pscustomobject]@{} }
    Set-MediaGateway $mcpEnv
    $cfg.mcp | Add-Member media ([pscustomobject][ordered]@{
      type        = 'local'
      command     = @($mcpPython, $mcpScript)
      environment = $mcpEnv
      enabled     = $true
    }) -Force
    [IO.File]::WriteAllText($ConfigFile, ($cfg | ConvertTo-Json -Depth 20), (New-Object Text.UTF8Encoding $false))
    Ok "media 도구: $mcpPython  (게이트웨이 $GatewayUrl)"
  }
}

# ---------------------------------------------------------------- 5-3. 브라우저 제어 (선택)
# MoruDesk 가 크롬이나 Edge 에서 웹 작업을 하게 한다. 이미 등록된 PC 에서는 다시 묻지 않는다.
# 실패해도 나머지 설치는 그대로 끝낸다 (install-browser.cmd 로 따로 다시 할 수 있다).
$browserInstaller = Join-Path $ScriptDir 'install-browser.ps1'
$mcp = if ($cfg.PSObject.Properties['mcp']) { $cfg.mcp } else { $null }
$hasBrowse = $mcp -and ($mcp.browse -or $mcp.servers.browse)
if ((Test-Path -LiteralPath $browserInstaller) -and -not $hasBrowse) {
  if ($null -eq $BrowserChoice -and $InstallApp -and -not [Console]::IsInputRedirected) {
    Step '브라우저 제어 (선택)'
    Write-Host '    MoruDesk 가 이 PC 의 크롬이나 Edge 에서 로그인된 상태 그대로 웹 작업을 할 수 있습니다.'
    Write-Host '    AI 가 읽은 페이지의 내용은 모델 서버로 보내집니다.'
    $BrowserChoice = (Read-Host '    설치할까요? (y = 설치, Enter = 건너뜀)').Trim() -in 'y', 'yes', '예', '네', 'ㅛ'
    if (-not $BrowserChoice) { Ok '건너뜁니다. 나중에 install-browser.cmd 로 설치할 수 있습니다.' }
  }
  if ($BrowserChoice) {
    try { & $browserInstaller }
    catch { Warn ("브라우저 제어 설치 실패: " + $_.Exception.Message + "  (나중에 install-browser.cmd 로 다시 할 수 있습니다)") }
  }
}

# ---------------------------------------------------------------- 6. 서버 재시작 + 테스트
if ($cli) {
  Step '백그라운드 서버 재시작 (새 키 반영)'
  # Windows PowerShell 5.1 은 ErrorActionPreference=Stop 에서 프로그램이 stderr 에 한 줄만 써도(로그·경고 포함)
  # 2>&1 로 받는 순간 설치 전체를 멈춘다. 여기서는 Continue 로 받아 글자로만 본다.
  $native = { param($argv) $ErrorActionPreference = 'Continue'; & $cli @argv 2>&1 | ForEach-Object { "$_" } }
  $out = & $native @('service', 'restart')
  if ($LASTEXITCODE -eq 0) { Ok '재시작 완료' } else { Warn '재시작하지 못했습니다. MoruDesk 앱을 완전히 종료 후 다시 실행하세요.' }

  if (-not $SkipTest) {
    Step '테스트 호출'
    # 막 다시 켠 서버는 게이트웨이 모델 목록을 받기 전이라 "Model unavailable" 을 낼 수 있어 한 번 더 기다렸다 시도한다.
    # 테스트가 실패해도 설치는 이미 끝났으므로 경고만 하고 넘어간다.
    Push-Location $env:TEMP
    try {
      foreach ($try in 1..2) {
        $out = @(& $native @('run', '-m', $cfg.model, '숫자만 답해: 1+1'))
        $ok = $LASTEXITCODE -eq 0 -and -not ($out -match 'Error')
        if ($ok -or $try -eq 2) { break }
        Start-Sleep -Seconds 15
      }
      if ($ok) { Ok (($out | Select-Object -Last 1)) }
      else { Warn ("테스트 호출이 실패했습니다. 설치는 끝났으니 MoruDesk 를 열어 직접 질문해 보세요.`n" + ($out -join "`n")) }
    } finally { Pop-Location }
  }
}

if ($Launch) {
  $app = Find-App
  if ($app) {
    Get-Process -Name $app.BaseName -ErrorAction SilentlyContinue | Stop-Process -Force   # 새 키·모델로 다시 켠다
    Start-Process $app.FullName | Out-Null
    Ok "실행: $($app.Name)"
  }
}

Write-Host "`n설치 완료. (MoruDesk 가 이미 열려 있었다면 완전히 종료 후 다시 실행해야 mc-python 이 잡힙니다)" -ForegroundColor Green

# 테스트 호출의 종료 코드가 설치 결과로 넘어가지 않게 한다 (connect.cmd 는 이 값으로 성공/실패를 판단).
exit 0
