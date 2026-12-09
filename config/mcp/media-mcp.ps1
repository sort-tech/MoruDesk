# LiteLLM 게이트웨이 이미지/영상 생성용 MCP 서버 (PowerShell, 추가 설치 불필요)
# OpenCode 가 stdio 로 실행합니다. 도구: generate_image, generate_video, video_status
$ErrorActionPreference = 'Stop'
$utf8 = New-Object Text.UTF8Encoding $false
[Console]::InputEncoding  = $utf8
[Console]::OutputEncoding = $utf8
$stdin  = New-Object IO.StreamReader([Console]::OpenStandardInput(), $utf8)
$stdout = New-Object IO.StreamWriter([Console]::OpenStandardOutput(), $utf8)
$stdout.AutoFlush = $true
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Get-Env($n, $def) {
  $v = [Environment]::GetEnvironmentVariable($n)
  if (-not $v) { $v = [Environment]::GetEnvironmentVariable($n, 'User') }
  if ($v) { $v } else { $def }
}
$Base       = (Get-Env 'LITELLM_BASE_URL' 'http://192.168.0.3:4000').TrimEnd('/') + '/v1'
$ImageModel = Get-Env 'LITELLM_IMAGE_MODEL' 'sy-image'
$VideoModel = Get-Env 'LITELLM_VIDEO_MODEL' 'sy-video'

function Get-Headers {
  $k = Get-Env 'LITELLM_API_KEY' $null
  if (-not $k) { throw 'LITELLM_API_KEY 환경변수가 없습니다. 설치 스크립트를 다시 실행하세요.' }
  @{ Authorization = "Bearer $k" }
}

function Get-OutDir($dir) {
  if (-not $dir) { $dir = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'OpenCode' }
  $d = Join-Path $dir 'generated'
  New-Item -ItemType Directory -Force $d | Out-Null
  $d
}
function Stamp { Get-Date -Format 'yyyyMMdd-HHmmss' }

function Invoke-Gateway($Method, $Path, $Body, $TimeoutSec, $OutFile) {
  for ($i = 0; ; $i++) {
    try {
      $p = @{ Method = $Method; Uri = "$Base$Path"; Headers = (Get-Headers); TimeoutSec = $TimeoutSec; UseBasicParsing = $true }
      if ($Body) { $p.Body = $utf8.GetBytes(($Body | ConvertTo-Json -Depth 5 -Compress)); $p.ContentType = 'application/json' }
      if ($OutFile) { Invoke-WebRequest @p -OutFile $OutFile | Out-Null; return }
      $r = Invoke-WebRequest @p
      return ($utf8.GetString($r.RawContentStream.ToArray()) | ConvertFrom-Json)
    } catch {
      $code = $null
      if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
      if ($code -eq 429 -and $i -lt 6) { Start-Sleep 20; continue }   # 게이트웨이 동시 처리 한도
      throw
    }
  }
}

function Save-Video($id, $dir) {
  $f = Join-Path (Get-OutDir $dir) "video-$(Stamp).mp4"
  Invoke-Gateway GET "/videos/$id/content" $null 600 $f
  $f
}

$Tools = @(
  @{ name = 'generate_image'
     description = '사용자가 이미지(그림, 사진, 일러스트, 로고 등)를 만들어 달라고 할 때 사용. 사내 게이트웨이 sy-image 모델로 생성해 output_dir\generated 에 PNG 로 저장하고 경로를 돌려준다. 몇 분 걸릴 수 있다.'
     inputSchema = @{ type = 'object'; required = @('prompt'); properties = @{
       prompt     = @{ type = 'string'; description = '만들 이미지 설명 (영어로 자세히 쓰면 품질이 좋아짐)' }
       size       = @{ type = 'string'; description = '예: 1024x1024. 생략 가능' }
       output_dir = @{ type = 'string'; description = '저장할 폴더. 현재 작업 폴더(절대 경로)를 넣는다' } } } },
  @{ name = 'generate_video'
     description = '사용자가 영상(동영상, 짧은 클립)을 만들어 달라고 할 때 사용. 사내 게이트웨이 sy-video 모델로 생성해 output_dir\generated 에 MP4 로 저장한다. 시간이 오래 걸리면 작업 ID 를 돌려주며, 나중에 video_status 로 받는다.'
     inputSchema = @{ type = 'object'; required = @('prompt'); properties = @{
       prompt       = @{ type = 'string'; description = '만들 영상 설명 (영어 권장)' }
       seconds      = @{ type = 'string'; description = '길이(초). 예: 4' }
       size         = @{ type = 'string'; description = '예: 832x480' }
       wait_minutes = @{ type = 'number'; description = '완료를 기다릴 최대 시간(분). 기본 10' }
       output_dir   = @{ type = 'string'; description = '저장할 폴더. 현재 작업 폴더(절대 경로)를 넣는다' } } } },
  @{ name = 'video_status'
     description = 'generate_video 가 돌려준 작업 ID 의 상태를 확인하고, 완료되었으면 MP4 로 저장한다.'
     inputSchema = @{ type = 'object'; required = @('id'); properties = @{
       id         = @{ type = 'string' }
       output_dir = @{ type = 'string'; description = '저장할 폴더(절대 경로)' } } } }
)

function Invoke-Tool($name, $a) {
  switch ($name) {
    'generate_image' {
      $body = @{ model = $ImageModel; prompt = $a.prompt; n = 1 }
      if ($a.size) { $body.size = $a.size }
      $r = Invoke-Gateway POST '/images/generations' $body 1200
      $item = $r.data[0]
      $f = Join-Path (Get-OutDir $a.output_dir) "image-$(Stamp).png"
      if ($item.b64_json) { [IO.File]::WriteAllBytes($f, [Convert]::FromBase64String($item.b64_json)) }
      elseif ($item.url) { Invoke-WebRequest -UseBasicParsing $item.url -OutFile $f -TimeoutSec 300 | Out-Null }
      else { throw '이미지 응답에 데이터가 없습니다.' }
      return "이미지를 저장했습니다: $f"
    }
    'generate_video' {
      $body = @{ model = $VideoModel; prompt = $a.prompt }
      if ($a.seconds) { $body.seconds = [string]$a.seconds }
      if ($a.size) { $body.size = $a.size }
      $job = Invoke-Gateway POST '/videos' $body 120
      $wait = 10; if ($a.wait_minutes) { $wait = [double]$a.wait_minutes }
      $until = (Get-Date).AddMinutes($wait); $st = $job
      while ((Get-Date) -lt $until) {
        if ($st.status -eq 'completed') { return "영상을 저장했습니다: $(Save-Video $job.id $a.output_dir)" }
        if ($st.status -eq 'failed') { throw "영상 생성 실패: $($st.error | ConvertTo-Json -Compress)" }
        Start-Sleep 10
        $st = Invoke-Gateway GET "/videos/$($job.id)" $null 30
      }
      return "아직 생성 중입니다 (상태: $($st.status), 진행률: $($st.progress)%). 작업 ID: $($job.id)`n나중에 video_status 에 이 ID 를 넣어 받으세요."
    }
    'video_status' {
      $st = Invoke-Gateway GET "/videos/$($a.id)" $null 30
      if ($st.status -eq 'completed') { return "영상을 저장했습니다: $(Save-Video $a.id $a.output_dir)" }
      if ($st.status -eq 'failed') { return "영상 생성 실패: $($st.error | ConvertTo-Json -Compress)" }
      return "아직 생성 중입니다 (상태: $($st.status), 진행률: $($st.progress)%)."
    }
    default { throw "알 수 없는 도구: $name" }
  }
}

function Send($obj) { $stdout.WriteLine(($obj | ConvertTo-Json -Depth 20 -Compress)) }

while ($null -ne ($line = $stdin.ReadLine())) {
  if (-not $line.Trim()) { continue }
  try { $msg = $line | ConvertFrom-Json } catch { continue }
  if ($null -eq $msg.id) { continue }   # 알림(notification)은 응답 없음
  $result = $null; $err = $null
  switch ($msg.method) {
    'initialize' {
      $pv = '2024-11-05'; if ($msg.params.protocolVersion) { $pv = $msg.params.protocolVersion }
      $result = @{ protocolVersion = $pv; capabilities = @{ tools = @{} }; serverInfo = @{ name = 'litellm-media'; version = '1.0.0' } }
    }
    'ping'       { $result = @{} }
    'tools/list' { $result = @{ tools = $Tools } }
    'tools/call' {
      try   { $text = Invoke-Tool $msg.params.name $msg.params.arguments; $result = @{ content = @(@{ type = 'text'; text = [string]$text }) } }
      catch { $result = @{ isError = $true; content = @(@{ type = 'text'; text = "오류: $($_.Exception.Message)" }) } }
    }
    default { $err = @{ code = -32601; message = "Method not found: $($msg.method)" } }
  }
  if ($err) { Send @{ jsonrpc = '2.0'; id = $msg.id; error = $err } }
  else      { Send @{ jsonrpc = '2.0'; id = $msg.id; result = $result } }
}
