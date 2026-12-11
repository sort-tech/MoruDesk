<#
.SYNOPSIS
  MoruDesk 설정 묶음(지침/명령/스킬/MCP)을 GitHub 최신 릴리즈로 업데이트합니다.
  opencode.json 과 API 키는 건드리지 않습니다.

  설치 스크립트가 하루 한 번 실행되도록 작업 스케줄러(MultiCode-ConfigUpdate)에 등록합니다.
  수동 실행: powershell -ExecutionPolicy Bypass -File update-config.ps1 [-Force]
#>
[CmdletBinding()]
param(
  [string]$Repo = 'sort-tech/MoruDesk',
  [switch]$Force
)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$ConfigDir   = Join-Path $env:USERPROFILE '.config\opencode'
$VersionFile = Join-Path $ConfigDir '.multicode-version'
$Headers     = @{ 'User-Agent' = 'multicode-updater'; Accept = 'application/vnd.github+json' }
if ($env:MULTICODE_GITHUB_TOKEN) { $Headers.Authorization = "Bearer $env:MULTICODE_GITHUB_TOKEN" }  # 비공개 저장소일 때만

# 최신 릴리즈가 있으면 그 태그, 없으면 main 브랜치 최신 커밋 기준
try {
  $rel = Invoke-RestMethod -Headers $Headers -TimeoutSec 20 "https://api.github.com/repos/$Repo/releases/latest"
  $version = $rel.tag_name
  $zipUrl  = $rel.zipball_url
} catch {
  $commit  = Invoke-RestMethod -Headers $Headers -TimeoutSec 20 "https://api.github.com/repos/$Repo/commits/main"
  $version = 'main-' + $commit.sha.Substring(0, 7)
  $zipUrl  = "https://api.github.com/repos/$Repo/zipball/main"
}

$current = if (Test-Path -LiteralPath $VersionFile) { (Get-Content -LiteralPath $VersionFile -Raw).Trim() } else { '' }
# 휴대용 파이썬도 새 버전이 있으면 갱신 (설치돼 있을 때만)
function Update-Python {
  $py = Join-Path $ConfigDir 'install-python.ps1'
  if (Test-Path -LiteralPath $py) {
    try { & $py -Repo $Repo -UpdateOnly } catch { Write-Host "파이썬 업데이트 실패: $($_.Exception.Message)" }
  }
}

# MoruDesk 앱이 설정을 관리하는 PC(앱이 켜질 때 config 를 넣고 .multicode-config.json 을 남김)는 앱 업데이트로 갱신된다.
# 두 곳에서 같은 파일을 고치지 않도록 여기서는 config 를 건너뛰고 파이썬만 확인한다. -Force 여도 마찬가지:
# 여기서 덮어쓰면 앱은 그 파일을 사용자가 고친 것으로 보고 이후 앱 업데이트로 다시는 갱신하지 않는다.
if (Test-Path -LiteralPath (Join-Path $ConfigDir '.multicode-config.json')) {
  Write-Host 'MoruDesk 앱이 설정을 관리합니다. config 는 앱 업데이트로 갱신됩니다.'
  if ($Force) {
    Write-Host '(-Force 여도 config 는 덮어쓰지 않습니다. 파이썬만 확인합니다.)'
  }
  Update-Python
  return
}

if ($current -eq $version -and -not $Force) { Write-Host "이미 최신입니다 ($version)"; Update-Python; return }

$tmp = Join-Path $env:TEMP ("multicode-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $tmp | Out-Null
try {
  $zip = Join-Path $tmp 'pkg.zip'
  Invoke-WebRequest -UseBasicParsing -Headers $Headers -TimeoutSec 120 $zipUrl -OutFile $zip
  Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $tmp 'x')
  $src = Get-ChildItem -LiteralPath (Join-Path $tmp 'x') -Directory | Select-Object -First 1
  $cfg = Join-Path $src.FullName 'config'
  if (-not (Test-Path -LiteralPath $cfg)) { throw '패키지에 config 폴더가 없습니다.' }

  New-Item -ItemType Directory -Force $ConfigDir | Out-Null
  foreach ($item in Get-ChildItem -LiteralPath $cfg) { Copy-Item -LiteralPath $item.FullName -Destination $ConfigDir -Recurse -Force }
  # 업데이트 스크립트 자신도 최신으로
  foreach ($name in @('update-config.ps1', 'install-python.ps1')) {
    $f = Join-Path $src.FullName $name
    if (Test-Path -LiteralPath $f) { Copy-Item -LiteralPath $f -Destination (Join-Path $ConfigDir $name) -Force }
  }

  Set-Content -LiteralPath $VersionFile -Value $version -Encoding ASCII
  Write-Host "업데이트 완료: $current -> $version"
} finally {
  Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
Update-Python
