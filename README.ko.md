# MoruDesk

[English](README.md) | **한국어**

**내 LiteLLM 게이트웨이에 연결해 쓰는 Windows용 오픈소스 AI 데스크톱 앱.** 한글(HWPX·HWP)·워드·엑셀·파워포인트·PDF 문서 작업과 데이터 분석·차트를 채팅으로 합니다. [OpenCode](https://opencode.ai) 를 바탕으로 만들었습니다.

**[⬇ Windows용 내려받기](https://github.com/sort-tech/MoruDesk/releases/latest)** · [내 LiteLLM에 연결하기](#내-litellm에-연결하기) · [앱 기능](#앱-기능) · [오류 신고](#오류-신고)

![MoruDesk 새 세션 화면: 한글 공문·보고서, 문서 요약, 문장 다듬기, 엑셀·차트, 문서 비교, 영문 번역 카드](images/new-session.ko.png)

- **한글 문서**: 공문·보고서를 `.hwpx` 로 쓰고, `.hwp`·`.hwpx` 를 읽고, 두 문서의 신구대조표를 만듭니다.
- **엑셀·데이터**: CSV·엑셀을 파이썬으로 집계하고 차트를 그립니다. 파이썬은 앱에 들어 있어 따로 설치하지 않습니다.
- **내 서버의 모델**: 채팅·이미지·영상·음성 모델을 내 LiteLLM 게이트웨이에서 읽어 옵니다.
- **확인 후 실행**: 승인 모드로 파일 편집과 명령 실행을 어디까지 맡길지 정합니다.

## 내 LiteLLM에 연결하기
준비물: Windows PC, 실행 중인 [LiteLLM 프록시](https://docs.litellm.ai/docs/simple_proxy), 그 프록시의 API 키.

1. [최신 릴리스](https://github.com/sort-tech/MoruDesk/releases/latest)에서 `MoruDesk-Setup-x.y.z.exe` 를 받아 설치합니다.
2. 앱에서 **설정 → 프로바이더 → LiteLLM 게이트웨이** 를 열고 주소(예: `http://litellm.example.com:4000`)와 API 키를 저장합니다.
3. 모델 목록이 자동으로 채워지면 새 세션에서 카드를 고르거나 바로 질문합니다.

이미지·영상·음성 기능은 게이트웨이에 해당 모델이 있을 때만 동작합니다. 여러 PC 에 주소와 키까지 넣어 나눠 주려면 아래 [배포 폴더](#설치)를 쓰세요. 설정을 손으로 하나씩 적용하는 방법과 앱 패치 설명은 [GUIDE.md](GUIDE.md) 에 있습니다.

## 설치
**[최신 릴리스](https://github.com/sort-tech/MoruDesk/releases/latest)의 `MoruDesk-Setup-x.y.z.exe` 하나만 설치하면 됩니다 (Windows).** 앱이 켜질 때 지침·명령·스킬·이미지/영상/음성 도구(`config\`)를 `%USERPROFILE%\.config\opencode` 에 넣고 `opencode.json` 에 `media` 도구를 등록합니다. 그다음 설정 → 프로바이더 → LiteLLM 게이트웨이 에 주소와 키를 저장하면 채팅 모델과 이미지·영상·음성 모델을 게이트웨이에서 자동으로 읽어 옵니다.
- 사용자가 고친 파일은 덮어쓰지 않고, 앱이 넣은 그대로인 파일만 앱 업데이트 때 바뀝니다. 앱이 처음 들어가기 전에 있던 파일은 `.multicode-backup\날짜\` 에 남기고 바꿉니다.
- 코드 서명이 없어 처음 설치할 때 Windows SmartScreen 경고가 뜨면 **추가 정보 → 실행**을 누릅니다.
- 예전 이름인 MultiCode 1.0.x 가 깔린 PC 는 설치할 때 앱 설정을 옮기고 예전 앱을 지웁니다. 대화 기록과 게이트웨이 키는 그대로입니다.
- 앱이 설정을 관리하는 PC 에서는 매일 업데이트 작업(`update-config.ps1`)이 config 를 건너뜁니다.
- 회사에서 주소와 키가 든 **배포 폴더**를 받았다면 그 안의 `install.cmd` 를 더블클릭합니다. 배포 폴더의 설치·연결 스크립트는 이 저장소에 없습니다.
- 앱 없이 공식 OpenCode 에 직접 설정하는 방법은 [GUIDE.md](GUIDE.md) 1~7장에 있습니다.

## 브라우저 제어 (선택)
MoruDesk 가 이 PC 의 **크롬이나 Edge** 에서 로그인된 상태 그대로 웹 작업(열기, 읽기, 클릭, 입력)을 합니다. 오픈소스 [browse](https://github.com/anomalyco/browse)(MIT)를 씁니다. 처음에는 없이 설치되고, 필요할 때 추가합니다(Windows 용 MoruDesk 1.0.9 이상).
1. "내 크롬에서 메일 열어줘"처럼 시키면 입력창 위에 **설치** 버튼이 나옵니다. 설정 → 브라우저에도 같은 버튼이 있고, 설치가 끝나면 사라집니다.
2. 크롬(없으면 Edge)에 열린 페이지에서 **browse** 확장을 추가합니다. 추가하면 자동으로 연결됩니다.
3. 요청을 다시 보냅니다.

- AI 가 읽은 페이지 내용은 모델 서버로 보내지고, 로그인된 계정으로 실제 등록·제출이 됩니다. 수동·편집 수락·계획 모드는 누르기·입력·제출처럼 웹페이지를 움직이는 작업 전에 묻고(열기와 읽기는 묻지 않습니다), **자동 모드는 묻지 않습니다.** 걱정되면 크롬에 프로필을 따로 만들어 거기에 확장을 추가하세요.
- 프로그램은 정해 둔 버전을 npm 에서 받아 내용을 확인한 뒤 `%USERPROFILE%\.local\bin` 에 두고, 자동 업데이트는 끕니다.
- 코드 서명이 없는 프로그램이라 스마트 앱 컨트롤이나 회사 정책이 막을 수 있습니다.
- 버튼으로 설치하려면 인터넷이 필요합니다. npm 이나 크롬 웹스토어에 접속되지 않는 PC 에는 버튼 대신 그 사실을 알려 줍니다.
- 제거: 이 저장소의 [install-browser.ps1](install-browser.ps1) 을 받아 `powershell -ExecutionPolicy Bypass -File install-browser.ps1 -Remove` 를 실행한 뒤, 브라우저에서 browse 확장을 지웁니다.

## 업데이트
- **MoruDesk 앱이 설치된 PC:** 앱 자동 업데이트가 config 와 파이썬까지 함께 바꿉니다. 매일 업데이트 작업은 쓰지 않습니다.
- **앱 없이 CLI 만 쓰는 PC:** 배포 폴더로 설치했다면 작업 스케줄러의 `MultiCode-ConfigUpdate` 가 매일 09:00 에 이 저장소의 **최신 릴리즈**(릴리즈가 없으면 main 브랜치)로 `config\` 내용을 갱신합니다. `opencode.json` 과 API 키는 건드리지 않습니다.
- 배포하는 쪽: [RELEASE.md](RELEASE.md) 순서대로 `app/VERSION` 을 올리고 `app-vX.Y.Z` 태그를 푸시하면, 빌드가 끝난 뒤 GitHub 릴리스가 만들어지고 설치된 앱은 자동 업데이트, CLI 만 쓰는 PC 는 다음 날 반영됩니다. 설정(`config\`)만 바꿨을 때도 같은 방법으로 배포합니다.
- 휴대용 파이썬도 같은 작업에서 `python-runtime` 릴리즈에 새 버전이 있으면 갱신합니다.
- 바로 받으려면: `powershell -ExecutionPolicy Bypass -File %USERPROFILE%\.config\opencode\update-config.ps1 -Force`

## 오류 신고
- 앱의 오류 화면 **GitHub 이슈로 신고**, 도움말 > **버그 신고**·**피드백 보내기**, 배포 폴더의 스크립트가 실패했을 때 창에 나오는 링크는 이 저장소의 [이슈 양식](.github/ISSUE_TEMPLATE)을 엽니다 (GitHub 계정 필요).
- 오류 내용·단계·버전·OS 가 채워져 열립니다. **이 저장소는 공개**라 API 키·토큰·서버 주소·IP·이메일·사용자 이름은 가려서 채우지만, 올리기 전에 한 번 더 확인하세요. 로그는 자동으로 붙이지 않습니다.

## 함께 들어 있는 파이썬
앱에 휴대용 파이썬이 들어 있어, PC 에 파이썬이 없어도 문서·데이터 작업을 합니다. 관리자 권한은 필요 없고, 앱이 `mc-python` 명령을 PATH 에 넣습니다.
- 문서: python-docx, python-pptx, openpyxl, python-hwpx, pypdf·pypdfium2·pdfplumber
- 데이터: pandas(+pyarrow), duckdb(+CP949 를 바로 읽는 encodings 확장), python-calamine, charset-normalizer
- 통계: scipy, statsmodels, scikit-learn · 그래프: matplotlib, seaborn, plotly, 한글 글꼴 Pretendard(OFL)
- 목록: `runtime\requirements.txt`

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

바뀐 점의 자세한 내용은 [app/README.md](app/README.md) 에 있습니다.

## 기본으로 들어가는 명령·스킬·도구
| 종류 | 이름 | 하는 일 |
|---|---|---|
| 명령 | `/hwp` | 한글 공문·보고서(.hwpx) 작성 |
| 명령 | `/summarize` | 파일(한글 포함)·붙여넣은 글 요약 |
| 명령 | `/polish` | 공문체 교정·문장 다듬기·회신 초안 |
| 명령 | `/compare` | 두 문서(한글·워드·PDF·엑셀) 비교·신구대조표. 비교 도구 `mc_compare` 가 바뀐 곳을 찾고, 원하면 .docx·.xlsx·.hwpx 로 저장 |
| 도구 | `mc_convert` | 문서 형식 바꾸기: 한글↔워드, .hwp→.hwpx, PDF 로 저장·예전 .doc/.ppt/.xls → 새 형식(그 PC 의 오피스·한글로). 배포용·암호 문서와 안 되는 경우는 사용자가 할 일을 알려 줌 |
| 도구 | `mc_doc` | 워드·파워포인트 만들기: AI 는 내용만 쓰고 용지(A4·16:9)·글꼴·표·차트 모양은 도구가 맡음. 긴 내용은 여러 장으로 나누고, 넘친 글·빈 칸·남은 견본 글을 저장할 때 알려 줌 |
| 명령 | `/translate` | 한↔영 번역 |
| 명령 | `/email` | 업무 메일 초안 |
| 명령 | `/minutes` | 회의 메모 → 회의록 워드 파일 |
| 명령 | `/ppt` `/word` `/excel` | 발표자료·문서·엑셀 작업 |
| 명령 | `/image` `/video` `/voice` | 이미지·영상·음성 생성 (게이트웨이의 이미지·영상·음성 모델) |
| 명령 | `/review` | 코드 변경사항 리뷰 |
| 스킬 | office-pptx, office-docx, office-xlsx, office-hwp, pdf | 문서 파일 만들기·읽기 방법 (한글 .hwp/.hwpx 포함) |
| 스킬 | data-analysis | 큰 CSV·엑셀 집계·통계·예측·그래프·대시보드 (pandas / duckdb, 공용 함수 `mc_data.py`) |
| MCP | media | 게이트웨이 이미지·영상·음성 생성 도구 (`generate_image`, `generate_video`, `video_status`, `generate_speech`)와 그림 읽기(`read_image`: 스캔 PDF·복잡한 표를 게이트웨이의 그림 보는 모델로 읽음) |
| 지침 | MORUDESK.md | 한국어, 결과물은 `generated\` 에 저장, "기억해" 내용과 알아서 기억한 내용(대화에서 바로 취소 가능)은 memory.md 에 저장하고 모든 대화에 넣음. 내 지침과 기억은 설정 > 지침과 기억에서 고침 |

## 기능 추가하는 법
| 넣을 것 | 위치 |
|---|---|
| 공통 지침 | `config\AGENTS.md` (앱은 `MORUDESK.md` 로 넣음) |
| 슬래시 명령 | `config\commands\이름.md` (본문의 `$ARGUMENTS` 에 입력값이 들어감) |
| 스킬 | `config\skills\이름\SKILL.md` |
| 전용 에이전트 | `config\agents\이름.md` |
| MCP 서버 | `opencode.json` 의 `mcp` |
| 프로젝트별 설정 | 각 프로젝트 루트의 `opencode.json`, `AGENTS.md` |

## 라이선스
MoruDesk 는 소스를 공개하는 [Business Source License 1.1](LICENSE) 로 배포합니다. 오픈소스 라이선스는 아닙니다.

- **개인, 그리고 100명 미만인 조직:** 업무용까지 무료입니다. 인원은 계열사를 포함해 직원과 개인 계약직을 모두 셉니다.
- **100명 이상인 조직:** 테스트와 평가는 무료이고, 실제 업무에 쓰려면 저작권자에게 별도 사용 허락을 받아야 합니다.
- 각 버전은 공개하고 4년이 지나면 Apache License 2.0 으로 바뀝니다.
- 1.0.9 까지의 버전은 계속 Apache License 2.0 입니다.

위는 요약이고, 효력은 [LICENSE](LICENSE) 원문에 있습니다.

데스크톱 앱은 MIT 라이선스로 배포되는 [OpenCode](https://github.com/anomalyco/opencode)(© Anomaly Innovations, Inc.)를 바탕으로 만듭니다. OpenCode v2.4.6 의 소스를 `app/` 에 두고 거기서 고칩니다. OpenCode 의 MIT 라이선스 원문은 [NOTICE](NOTICE) 에 있고, 저작권 표시와 서드파티 고지는 앱(설정 → 정보)에 그대로 남겨 둡니다.
