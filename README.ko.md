# MoruDesk: OpenCode + 사내 LiteLLM 게이트웨이 설치 패키지

[English](README.md) | **한국어**

[OpenCode](https://opencode.ai) 를 사내 LiteLLM 게이트웨이에 연결하고, 일반 사용자용 명령·스킬·이미지/영상 도구를 함께 설치하는 패키지입니다.

전체 구축 과정(수동 적용 방법, 커스텀 앱 패치 포함)은 [GUIDE.md](GUIDE.md) 를 보세요.

## 설치
**앱으로 쓰는 경우: [최신 릴리스](https://github.com/sort-tech/MoruDesk/releases/latest)의 `MoruDesk-Setup-x.y.z.exe` 하나만 설치하면 됩니다 (Windows).** 앱이 켜질 때 지침·명령·스킬·이미지/영상/음성 도구(`config\`)를 `%USERPROFILE%\.config\opencode` 에 넣고 `opencode.json` 에 `media` 도구를 등록합니다. 그다음 설정 → 프로바이더 → LiteLLM 게이트웨이 에 주소와 키를 저장하면 채팅 모델과 이미지·영상·음성 모델을 게이트웨이에서 자동으로 읽어 옵니다.
- 사용자가 고친 파일은 덮어쓰지 않고, 앱이 넣은 그대로인 파일만 앱 업데이트 때 바뀝니다. 앱이 처음 들어가기 전에 있던 파일은 `.multicode-backup\날짜\` 에 남기고 바꿉니다.
- 코드 서명이 없어 처음 설치할 때 Windows SmartScreen 경고가 뜨면 **추가 정보 → 실행**을 누릅니다.
- 예전 이름인 MultiCode 1.0.x 가 깔린 PC 는 설치할 때 앱 설정을 옮기고 예전 앱을 지웁니다. 대화 기록과 게이트웨이 키는 그대로입니다.
- 앱이 설정을 관리하는 PC 에서는 매일 업데이트 작업(`update-config.ps1`)이 config 를 건너뜁니다.

**주소와 키까지 한 번에 (배포 폴더):** 폴더에 `MoruDesk-Setup*.exe`, `install.cmd`, `install-opencode.ps1`, `config.json` 을 함께 두고 `install.cmd` 를 더블클릭하면, 그 폴더의 setup 버전으로 앱을 설치(이미 있으면 다시 설치·업데이트, 더 새 버전이 깔려 있으면 건너뜀)하고 `config.json` 의 게이트웨이 주소와 키로 연결한 뒤 앱을 띄웁니다. 키를 묻지 않습니다.
```json
{
  "gateway": "http://192.168.123.104:4100",
  "apiKey": "sk-..."
}
```
- `gateway`, `apiKey`: 사내망에서 바로 붙는 게이트웨이와 키 (`install.cmd`). `connect.cmd`(외부)는 기본 터널 `llm-test.opsora.dev`·포트 4100 을 쓰고 키는 같은 `apiKey` 를 씁니다. 다른 터널을 쓸 때만 `"tunnel": { "hostname": "...", "localport": 4100 }` 를 넣습니다.
- 기관에 맞춘 값 (없으면 기본값): `defaultModel`, `smallModel` 은 기본·보조 모델 이름(또는 이름의 일부), `compactionBuffer` 는 대화를 요약하기 전에 비워 둘 토큰 수입니다. 게이트웨이가 모델의 문맥 길이(`max_input_tokens`)를 알려 주지 않으면 앱은 20만 토큰으로 봅니다. 서버 한도가 6만4천인데 게이트웨이 설정을 바꿀 수 없으면 `"compactionBuffer": 150000` 을 넣어 5만에서 요약하게 합니다. 게이트웨이가 서버 한도보다 큰 길이(모델의 원래 길이)를 알려 주면 `"contextLimit": 65536` 처럼 서버의 실제 한도를 적습니다.
- 예시는 `config.example.json`. **키가 들어간 `config.json` 은 저장소에 올리지 않습니다** (`.gitignore`). 배포 폴더를 받은 사람은 누구나 그 키를 쓸 수 있으니, 사람마다 키를 따로 발급해 넣거나 사용량 한도를 건 키를 씁니다.
- 키는 PC 의 사용자 환경변수 `LITELLM_API_KEY` 에 저장되고, `opencode.json` 에는 `{env:LITELLM_API_KEY}` 만 적힙니다.

**앱 없이 CLI 로 쓰는 경우:**
1. 이 저장소를 내려받습니다 (Code → Download ZIP, 또는 Releases 의 최신 zip) 후 압축을 풉니다.
2. `install.cmd` 를 더블클릭하고, 안내에 따라 개인 LiteLLM API 키를 입력합니다.
   - MoruDesk 앱 setup(.exe)에는 파이썬이 들어 있어 따로 받을 필요가 없습니다.
   - 앱 없이 CLI 만 쓰는데 인터넷이 안 되는 PC 는 Releases 의 `python-runtime` 에서 `multicode-python-win64.zip` 을 받아 `install.cmd` 옆에 두고 실행합니다.

## 외부에서 테스트 (터널 접속)
사내망 밖에서는 `connect.cmd` 를 더블클릭합니다. 처음 한 번만 아래처럼 진행되고, 다음부터는 더블클릭하면 연결 후 바로 프로그램이 뜹니다.
1. 브라우저가 열리면 등록된 이메일 입력 → 메일로 온 1회용 번호 입력 (24시간 유지)
2. 처음이면 설치가 이어서 시작됩니다. `config.json` 에 `apiKey` 가 있으면 그 키를 쓰고, 없으면 키를 묻습니다 (관리자에게 따로 받은 키)
3. MoruDesk 가 실행됩니다

- 작업 표시줄에 최소화된 `MoruDesk tunnel` 창이 연결입니다. 닫으면 끊기고, 다시 `connect.cmd` 를 누르면 됩니다.
- 접속할 터널은 기본 `llm-test.opsora.dev`, 이 PC 포트 4100 입니다. 사이트가 다르면 `config.json` 에 `tunnel.hostname`, `tunnel.localport` 를 넣어 배포합니다. (예전 패키지의 `site.txt` 도 계속 읽습니다)
- `cloudflared.exe` 가 없으면 Cloudflare 공식 GitHub 릴리즈에서 `%LOCALAPPDATA%\MultiCode` 로 자동으로 받습니다.

## 브라우저 제어 (선택)
MoruDesk 가 이 PC 의 **크롬이나 Edge** 에서 로그인된 상태 그대로 웹 작업(열기, 읽기, 클릭, 입력)을 합니다. 오픈소스 [browse](https://github.com/anomalyco/browse)(MIT)를 씁니다. 처음에는 없이 설치되고, 필요할 때 추가합니다(Windows 용 MoruDesk 1.0.9 이상).
1. "내 크롬에서 메일 열어줘"처럼 시키면 입력창 위에 **설치** 버튼이 나옵니다. 설정 → 브라우저에도 같은 버튼이 있고, 설치가 끝나면 사라집니다.
2. 크롬(없으면 Edge)에 열린 페이지에서 **browse** 확장을 추가합니다. 추가하면 자동으로 연결됩니다.
3. 요청을 다시 보냅니다.

- AI 가 읽은 페이지 내용은 모델 서버로 보내지고, 로그인된 계정으로 실제 등록·제출이 됩니다. 수동·편집 수락·계획 모드는 누르기·입력·제출처럼 웹페이지를 움직이는 작업 전에 묻고(열기와 읽기는 묻지 않습니다), **자동 모드는 묻지 않습니다.** 걱정되면 크롬에 프로필을 따로 만들어 거기에 확장을 추가하세요.
- 프로그램은 정해 둔 버전을 npm 에서 받아 내용을 확인한 뒤 `%USERPROFILE%\.local\bin` 에 두고, 자동 업데이트는 끕니다. 인터넷이 안 되는 PC 는 `browse-windows-x64-baseline-0.4.0.tgz` 를 `install-browser.ps1` 옆에 둡니다 (확장은 웹스토어에서 받아야 함).
- 코드 서명이 없는 프로그램이라 스마트 앱 컨트롤이나 회사 정책이 막을 수 있습니다.
- 버튼으로 설치하려면 인터넷이 필요합니다. npm 이나 크롬 웹스토어에 접속되지 않는 PC 에는 버튼 대신 그 사실을 알려 줍니다.
- 앱의 버튼을 쓰지 않으려면 이 저장소를 내려받아(Code → Download ZIP) 압축을 풀고 `install-browser.cmd` 를 더블클릭한 뒤 MoruDesk 를 다시 켭니다. MoruDesk 와 함께 설치하려면 `install.cmd -Browser` 또는 `config.json` 에 `"browser": true`.
- 제거: `install-browser.cmd -Remove` 후 브라우저에서 browse 확장을 지웁니다.

## 업데이트
- **MoruDesk 앱이 설치된 PC:** 앱 자동 업데이트가 config 와 파이썬까지 함께 바꿉니다. 설치 스크립트는 매일 작업을 등록하지 않고, 예전에 등록된 것은 지웁니다.
- **앱 없이 CLI 만 쓰는 PC:** 설치 시 작업 스케줄러에 `MultiCode-ConfigUpdate` 가 등록되어 매일 09:00 에 이 저장소의 **최신 릴리즈**(릴리즈가 없으면 main 브랜치)로 `config\` 내용을 갱신합니다. `opencode.json` 과 API 키는 건드리지 않습니다.
- 배포하는 쪽: [RELEASE.md](RELEASE.md) 순서대로 `app/VERSION` 을 올리고 `app-vX.Y.Z` 태그를 푸시하면, 빌드가 끝난 뒤 GitHub 릴리스가 만들어지고 설치된 앱은 자동 업데이트, CLI 만 쓰는 PC 는 다음 날 반영됩니다. 설정(`config\`)만 바꿨을 때도 같은 방법으로 배포합니다.
- 휴대용 파이썬도 같은 작업에서 `python-runtime` 릴리즈에 새 버전이 있으면 갱신합니다.
- 바로 받으려면: `powershell -ExecutionPolicy Bypass -File %USERPROFILE%\.config\opencode\update-config.ps1 -Force`
- 자동 업데이트를 원하지 않으면 `install.cmd -NoAutoUpdate`

## 오류 신고
- 앱의 오류 화면 **GitHub 이슈로 신고**, 도움말 > **버그 신고**·**피드백 보내기**, `install.cmd`·`connect.cmd` 가 실패했을 때 창에 나오는 링크는 이 저장소의 [이슈 양식](.github/ISSUE_TEMPLATE)을 엽니다 (GitHub 계정 필요).
- 오류 내용·단계·버전·OS 가 채워져 열립니다. **이 저장소는 공개**라 API 키·토큰·서버 주소·IP·이메일·사용자 이름은 가려서 채우지만, 올리기 전에 한 번 더 확인하세요. 로그는 자동으로 붙이지 않습니다.

## 설치 스크립트가 하는 일
`install.cmd` 는 옆에 `MoruDesk-Setup*.exe` 가 있으면 앱부터 설치합니다. 앱이 있는 PC 에서는 5·6번을 앱이 대신 합니다.
1. 게이트웨이(기본 `http://192.168.0.3:4000`) 접속 확인
2. API 키를 묻고(화면에 표시 안 됨. 같은 게이트웨이에 다시 설치할 때는 저장된 키를 재사용하고, 주소가 바뀌면 다시 물음) 사용자 환경변수 `LITELLM_API_KEY`, `LITELLM_BASE_URL` 로 등록
3. OpenCode 가 없으면 `npm install -g opencode-ai` 로 설치 (Node.js 필요. 없으면 데스크톱 앱 설치 안내)
4. 키로 쓸 수 있는 채팅 모델을 읽어 `%USERPROFILE%\.config\opencode\opencode.json` 에 등록
   - OpenCode 기본 Free 모델은 숨기고 게이트웨이 모델만 표시
   - 이미지·영상·음성 생성 MCP 서버(`media`, `config\mcp\media-mcp.py` 를 휴대용 파이썬으로 실행) 등록
   - 기존 파일은 `opencode.json.bak-날짜` 로 백업
5. `config\` 폴더 내용(지침, 명령, 스킬, MCP 스크립트)을 전역 설정 폴더로 복사
6. 휴대용 파이썬 설치: `%LOCALAPPDATA%\MultiCode\python` 에 압축만 풀고 `mc-python` 명령을 PATH 에 추가 (PC 에 파이썬이 없어도 됨, 관리자 권한 불필요)
   - 문서: python-docx, python-pptx, openpyxl, python-hwpx, pypdf·pypdfium2·pdfplumber
   - 데이터: pandas(+pyarrow), duckdb(+CP949 를 바로 읽는 encodings 확장), python-calamine, charset-normalizer
   - 통계: scipy, statsmodels, scikit-learn · 그래프: matplotlib, seaborn, plotly, 한글 글꼴 Pretendard(OFL)
   - 목록: `runtime\requirements.txt`
   - 묶음은 `install.cmd` 옆의 zip → GitHub 릴리즈 `python-runtime` 순으로 찾음
7. OpenCode 백그라운드 서버 재시작 후 테스트 질문 1회

## 앱 기능
- **작업 카드**: 새 세션 화면에 한글 공문·보고서, 문서 요약, 문장 다듬기, 엑셀·차트, 문서 비교, 영문 번역 카드가 나옵니다.
- **승인 모드** (입력창 아래, 새로 쓰는 PC 의 기본은 자동)

  | 모드 | 동작 |
  |---|---|
  | 수동 | 읽기·검색만 바로 하고, 파일 편집과 명령 실행은 매번 확인 |
  | 편집 수락 | 프로젝트 안 파일 만들기·수정은 바로 하고, 명령 실행은 확인 |
  | 자동 | 대부분 바로 실행. 설치·옮기기, `git push`, 프로젝트 밖 파일은 확인 |
  | 계획 | 파일을 바꾸지 않고 읽기만 한 뒤 계획을 제시 |

  삭제는 "항상 허용"을 눌렀어도 확인을 받습니다. 자동 모드에서 사용자가 방금 쓴 글로 삭제를 시켰을 때만 바로 지웁니다.
- **미리보기**: 다 만든 문서·이미지는 대화 옆에 열리고, 음성·영상은 대화 안에서 재생됩니다.
- **첨부 파일**: 작업 폴더 밖에서 끌어다 놓은 파일은 작업 폴더의 `첨부` 폴더로 복사해서 씁니다. 원본은 그대로 둡니다.
- **한글 파일**: CP949 로 저장된 텍스트·CSV 와 한글 파일 이름을 깨지지 않게 읽습니다.
- **오류 안내**: 연결 안 됨, 키 없음, 모델 없음 같은 모델 오류를 한글로 알려 주고, 설정에서 고칠 수 있으면 **연결 설정 열기** 버튼을 보여 줍니다.

패치별 자세한 내용은 [app/README.md](app/README.md) 에 있습니다.

## 기본으로 들어가는 명령·스킬·도구
| 종류 | 이름 | 하는 일 |
|---|---|---|
| 명령 | `/hwp` | 한글 공문·보고서(.hwpx) 작성 |
| 명령 | `/summarize` | 파일(한글 포함)·붙여넣은 글 요약 |
| 명령 | `/polish` | 공문체 교정·문장 다듬기·회신 초안 |
| 명령 | `/compare` | 두 문서(한글·워드·PDF·엑셀) 비교·신구대조표. 비교 도구 `mc_compare` 가 바뀐 곳을 찾고, 원하면 .docx·.xlsx·.hwpx 로 저장 |
| 명령 | `/translate` | 한↔영 번역 |
| 명령 | `/email` | 업무 메일 초안 |
| 명령 | `/minutes` | 회의 메모 → 회의록 워드 파일 |
| 명령 | `/ppt` `/word` `/excel` | 발표자료·문서·엑셀 작업 |
| 명령 | `/image` `/video` `/voice` | 이미지·영상·음성 생성 (게이트웨이의 이미지·영상·음성 모델) |
| 명령 | `/review` | 코드 변경사항 리뷰 |
| 스킬 | office-pptx, office-docx, office-xlsx, office-hwp, pdf | 문서 파일 만들기·읽기 방법 (한글 .hwp/.hwpx 포함) |
| 스킬 | data-analysis | 큰 CSV·엑셀 집계·통계·예측·그래프·대시보드 (pandas / duckdb, 공용 함수 `mc_data.py`) |
| MCP | media | 게이트웨이 이미지·영상·음성 생성 도구 (`generate_image`, `generate_video`, `video_status`, `generate_speech`)와 그림 읽기(`read_image`: 스캔 PDF·복잡한 표를 게이트웨이의 그림 보는 모델로 읽음) |
| 지침 | AGENTS.md | 한국어, 결과물은 `generated\` 에 저장, "기억해" 내용은 memory.md 에 저장 |

## 옵션
```
install.cmd -ApiKey sk-xxxx                 # 키를 묻지 않고 바로 사용
install.cmd -GatewayUrl http://10.0.0.5:4000
install.cmd -DefaultModel gemma              # 기본 모델: 이름에 이 글자가 들어간 모델 (기본값 gpt-oss)
install.cmd -SmallModel gemma                # 보조 모델, 고르는 방식은 위와 같음 (기본값 gemma)
install.cmd -ModelPrefix sy                  # 같은 모델이 gb-·sy- 로 둘 다 있을 때 고를 앞글자 (기본값 gb)
install.cmd -SkipInstall -SkipTest -SkipPython
install.cmd -PythonZip D:\multicode-python-win64.zip
install.cmd -Browser                        # 브라우저 제어도 설치
```
키를 스크립트나 이 폴더에 적어 두지 마세요. 사람마다 자기 키를 쓰는 것을 권장합니다.

## 기능 추가하는 법
| 넣을 것 | 위치 |
|---|---|
| 공통 지침 | `config\AGENTS.md` |
| 슬래시 명령 | `config\commands\이름.md` (본문의 `$ARGUMENTS` 에 입력값이 들어감) |
| 스킬 | `config\skills\이름\SKILL.md` |
| 전용 에이전트 | `config\agents\이름.md` |
| MCP 서버 | 스크립트의 `mcp` 부분에 추가 |
| 프로젝트별 설정 | 각 프로젝트 루트의 `opencode.json`, `AGENTS.md` |

## 라이선스
MoruDesk 는 소스를 공개하는 [Business Source License 1.1](LICENSE) 로 배포합니다. 오픈소스 라이선스는 아닙니다.

- **개인, 그리고 100명 미만인 조직:** 업무용까지 무료입니다. 인원은 계열사를 포함해 직원과 개인 계약직을 모두 셉니다.
- **100명 이상인 조직:** 테스트와 평가는 무료이고, 실제 업무에 쓰려면 저작권자에게 별도 사용 허락을 받아야 합니다.
- 각 버전은 공개하고 4년이 지나면 Apache License 2.0 으로 바뀝니다.
- 1.0.6 까지의 버전은 계속 Apache License 2.0 입니다.

위는 요약이고, 효력은 [LICENSE](LICENSE) 원문에 있습니다.

데스크톱 앱은 MIT 라이선스로 배포되는 [OpenCode](https://github.com/anomalyco/opencode)(© Anomaly Innovations, Inc.)를 바탕으로 만듭니다. `app/patches` 의 패치가 그 소스를 고칩니다. OpenCode 의 MIT 라이선스 원문은 [NOTICE](NOTICE) 에 있고, 저작권 표시와 서드파티 고지는 앱(설정 → 정보)에 그대로 남겨 둡니다.
