# GitHub 배포 가이드

MoruDesk 를 GitHub 릴리스로 배포하는 방법입니다. 빌드와 업로드는 GitHub Actions 가 하고, 배포하는 사람은 **버전을 올리고 태그를 푸시**하면 됩니다.

## 1. 릴리스 종류

| 릴리스 | 만드는 방법 | 들어 있는 것 | 누가 받나 |
|---|---|---|---|
| **`app-vX.Y.Z`** (일반 배포) | `app-v` 태그 푸시 → `build-app` | Windows 설치 파일(`MoruDesk-Setup-X.Y.Z.exe`), 자동 업데이트 정보(`latest.yml`, `.blockmap`), 휴대용 파이썬 zip | 설치된 앱(자동 업데이트), 앱 없이 CLI 만 쓰는 PC(설정만, 매일 09:00) |
| `python-runtime` (사전 릴리스) | `runtime/` 이 main 에 반영되면 `build-python` 이 자동으로 덮어씀 | `multicode-python-win64.zip`, `.version` | 앱 없이 CLI 만 쓰는 PC 의 휴대용 파이썬 |

- 설치된 앱은 이 저장소의 **최신(Latest) 릴리스**의 `latest.yml` 을 보고 업데이트합니다.
- 앱 없이 CLI 만 쓰는 PC 의 `update-config.ps1` 도 **최신(Latest) 릴리스**의 소스에서 `config\` 만 가져갑니다.
- 앱 안에도 `config\` 가 들어 있어서, 앱이 켜질 때 설정 폴더에 넣습니다(앱 패치 0027). 그래서 **지침·명령·스킬만 바꾼 경우에도 `app-v` 릴리스로 배포합니다.** (3장 참고)

## 2. 앱 배포 순서 (일반)

### 2-1. 변경 사항을 main 에 머지
- PR 의 `build-app` 확인(Windows 빌드)이 통과했는지 봅니다. 실패한 채로 태그를 붙이면 릴리스 빌드도 실패합니다.

### 2-2. 버전 올리기
- `app/VERSION` 을 올려 main 에 반영합니다 (예: `1.0.2` → `1.0.3`). PR 로 해도 되고, 다른 변경과 같은 PR 에 넣어도 됩니다.
- **배포할 때마다 반드시 올립니다.** 같은 버전으로 다시 설치하면 앱이 예전 CLI(`%APPDATA%\ai.morudesk.desktop\cli\<버전>-x64`)를 계속 씁니다. 자동 업데이트도 버전이 올라가야 동작합니다.
- 번호 규칙: 고친 것만 있으면 끝자리(`1.0.3`), 기능이 늘면 가운데(`1.1.0`).

### 2-3. 태그 푸시
main 최신 상태에서, `VERSION` 과 **같은 번호**로 태그를 붙여 푸시합니다.

```bash
git checkout main
git pull --ff-only
cat app/VERSION
```

```bash
git tag -a app-v1.0.3 -m "MoruDesk 1.0.3"
```

```bash
git push origin refs/tags/app-v1.0.3
```

- 태그 번호와 `app/VERSION` 이 다르면 빌드가 처음 단계에서 멈춥니다 (`tag ... does not match app/VERSION`).
- GitHub 웹의 **Draft a new release 로 릴리스를 직접 만들지 않습니다.** 첨부 파일 없는 릴리스가 먼저 Latest 가 되어, 빌드가 끝날 때까지 설치된 앱의 자동 업데이트가 오류를 냅니다. 태그만 푸시하면 빌드가 끝난 뒤 릴리스가 자동으로 만들어집니다.

### 2-4. 빌드 확인
- 저장소의 **Actions → build-app** 에서 `app-v1.0.3` 실행을 봅니다. 30분 이상 걸립니다.
- 빌드가 **성공해야만** 마지막 단계에서 릴리스가 만들어집니다. 실패하면 아무것도 공개되지 않습니다.

```bash
gh run list -R sort-tech/MoruDesk -w build-app -L 3
```

### 2-5. 릴리스 확인
**Releases → `app-v1.0.3`** 에 아래 파일이 있어야 합니다.

| 파일 | 용도 |
|---|---|
| `MoruDesk-Setup-1.0.3.exe` | 새로 설치하는 PC 에 전달. 배포 폴더에 이 이름 그대로 둡니다 |
| `latest.yml` | 설치된 앱의 자동 업데이트가 읽음 — **없으면 자동 업데이트가 안 됨** |
| `*.blockmap` | 자동 업데이트 때 바뀐 부분만 받기 |
| `multicode-python-win64.zip`, `.version` | 휴대용 파이썬 (앱 안에도 들어 있음) |

- 이 릴리스가 **Latest** 로 표시돼야 합니다. (사전 릴리스로 바꾸지 않습니다.)
- 릴리스 설명(Release notes)은 자동으로 비어 있으니, 바뀐 점을 짧게 적어 두면 좋습니다.

```bash
gh release view app-v1.0.3 -R sort-tech/MoruDesk
```

### 2-6. 사용자 PC 반영
- **설치된 앱:** 앱이 업데이트를 확인할 때(시작 시 또는 앱 메뉴 → `업데이트 확인…`) 새 버전을 받아, 다시 시작하면 적용됩니다.
- **새 PC:** 릴리스의 `MoruDesk-Setup-X.Y.Z.exe` 를 전달합니다. 게이트웨이 주소·키는 설치 후 **설정 → 프로바이더** 에서 넣습니다.
- **앱 없이 CLI 만 쓰는 PC:** 다음 날 09:00 작업 스케줄러(`MultiCode-ConfigUpdate`)가 `config\` 와 휴대용 파이썬을 갱신합니다.

### 2-7. MultiCode → MoruDesk (1.0.5 부터)
- 저장소 이름이 `sort-tech/MultiCode` 에서 `sort-tech/MoruDesk` 로 바뀌었습니다. GitHub 가 예전 주소를 새 주소로 넘겨 주므로, 1.0.4 이하 앱도 자동 업데이트로 1.0.5 를 받습니다.
- 1.0.5 부터 앱 ID 가 `ai.morudesk.desktop`, 설치 폴더가 `%LOCALAPPDATA%\Programs\MoruDesk`, 앱 데이터가 `%APPDATA%\ai.morudesk.desktop` 입니다. 예전에는 공식 OpenCode 앱과 같은 `ai.opencode.desktop` 이라 한 PC 에 둘이 있으면 서로 덮어썼습니다.
- 1.0.5 설치 파일은 `Programs\ai.opencode.desktop` 에 `MultiCode.exe` 가 있으면 그 앱을 끄고, 앱 데이터(설정·초안·창 위치. 캐시·로그·CLI 복사본은 빼고)를 새 폴더로 옮긴 뒤 예전 앱을 지웁니다. 작업 표시줄 고정도 옮깁니다. 세션 기록과 게이트웨이 키는 OpenCode 폴더(`.local\share\opencode`)에 있어 그대로입니다. 공식 OpenCode(`OpenCode.exe`)는 건드리지 않습니다.
- 예전 앱 데이터 폴더(`%APPDATA%\ai.opencode.desktop`, CLI 복사본 포함 수백 MB)는 남겨 둡니다. 필요 없으면 지워도 됩니다.
- 이름만 바꾸고 그대로 둔 것: 휴대용 파이썬·`mc-python`·cloudflared 폴더 `%LOCALAPPDATA%\MultiCode`, 작업 스케줄러 `MultiCode-ConfigUpdate`, 환경변수 `MULTICODE_*`, `multicode-python-win64.zip`, 설정 폴더의 `.multicode-config.json`. 바꾸면 이미 설치된 PC 에 두 벌이 생깁니다.

## 3. 설정(config)만 바꿨을 때

- 지침(`AGENTS.md`), 명령(`commands\`), 스킬(`skills\`), `media-mcp.py` 만 바꿔도 **2장과 똑같이 `VERSION` 을 올리고 `app-v` 태그로 배포합니다.**
- 이유: 설정만 담은 릴리스(예: 태그 `v1.1.0`, 첨부 파일 없음)를 만들면 그것이 **Latest** 가 되는데, 거기에는 `latest.yml` 이 없어서 **설치된 앱의 자동 업데이트가 오류로 멈춥니다.** `app-v` 릴리스는 앱 PC 와 CLI PC 모두에 새 설정을 전달합니다.
- 앱은 사용자가 직접 고친 설정 파일은 덮어쓰지 않습니다 (앱이 넣은 그대로인 파일만 갱신). 기본 지침 `MORUDESK.md` 만은 항상 갱신하고, 고친 것이 있으면 `.multicode-backup\` 에 보관합니다.

## 4. 휴대용 파이썬

- `runtime/` (라이브러리 목록 `requirements.txt`, `build-python.sh`)을 바꿔 main 에 반영하면 `build-python` 이 자동으로 `python-runtime` 사전 릴리스를 덮어씁니다. 따로 할 일은 없습니다.
- 앱에 들어가는 파이썬은 앱을 빌드할 때 같은 스크립트로 새로 만들므로, 앱 사용자에게는 다음 `app-v` 배포 때 반영됩니다.

## 5. 문제가 생겼을 때

### 빌드가 실패했다 (릴리스가 안 생김)
1. Actions 의 실패한 실행에서 로그를 보고 원인을 고쳐 main 에 반영합니다.
2. 같은 번호로 다시 배포하려면 태그를 지우고 다시 붙입니다. 릴리스가 만들어지지 않았으므로 같은 번호를 써도 됩니다.

```bash
git push origin :refs/tags/app-v1.0.3
```

```bash
git tag -d app-v1.0.3
```

```bash
git pull --ff-only && git tag -a app-v1.0.3 -m "MoruDesk 1.0.3" && git push origin refs/tags/app-v1.0.3
```

### 릴리스는 나갔는데 문제가 있다
- **같은 번호로 다시 내지 않습니다.** 이미 받아 간 PC 는 같은 버전을 다시 받지 않습니다.
- 고친 뒤 `VERSION` 을 올려(`1.0.4`) 새로 배포합니다.
- 급하면 문제 있는 릴리스를 GitHub 에서 **Pre-release 로 바꾸거나 삭제**해, 바로 앞 릴리스가 Latest 가 되게 합니다. (태그 `app-v*` 를 지워도 소스에는 영향이 없습니다.)

### 앱에 보이는 버전이 다르다
- 설치한 앱의 사이드바·오류 화면에는 `app/VERSION` 이 보입니다 (`MoruDesk v1.0.3`).
- 개발 실행(`bun run dev`)한 앱은 `2.0.0-local-<숫자>` 로 보이는 것이 정상입니다.
- 설치했는데 예전 버전이 보이면, 같은 번호로 덮어 설치했는지 확인합니다 (2-2).

## 6. 처음 한 번만 확인할 것

- 저장소 **Settings → Actions → General → Workflow permissions** 가 워크플로에 쓰기를 허용하는지 확인합니다. 워크플로 파일에 `permissions: contents: write` 가 있어 릴리스를 만들 수 있습니다.
- 저장소가 **공개(public)** 라서 릴리스와 첨부 파일은 누구나 받을 수 있습니다. 키·비밀번호가 `config\` 나 앱 소스(`app/`)에 들어가지 않았는지 배포 전에 확인합니다.
- 저장소를 비공개로 바꾸면 자동 업데이트와 `update-config.ps1` 에 읽기 토큰이 필요합니다 (`MULTICODE_GITHUB_TOKEN`).

## 7. 한 줄 요약

```
PR 머지(빌드 통과) → app/VERSION 올림 → git tag app-vX.Y.Z → git push origin refs/tags/app-vX.Y.Z → Actions 성공 → Releases 확인(latest.yml)
```
