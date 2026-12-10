# 정식·베타 릴리스 채널 설계

> 상태: **설계만, 아직 구현·점검 안 함** (2026-12-10). 지금은 정식(`app-v*` 태그) 릴리스와 PR 빌드 Artifacts(테스트 유저에게 zip 으로 전달)만 있습니다.

## 목표

- 외부 테스트 유저는 **베타**를 받고, 새 베타가 나오면 앱이 스스로 업데이트한다 (zip 을 다시 보내지 않음).
- 정식 사용자에게는 베타가 절대 가지 않는다.
- 베타 유저는 정식이 나오면 정식으로 넘어간다.

## 구성 요약

| 단계 | 대상 | 버전 | 만드는 방법 | GitHub | 업데이트 |
|---|---|---|---|---|---|
| PR 빌드 | 개발자 | `VERSION` | PR / 수동 실행 | Actions Artifacts | 없음 (Releases 에 안 올라감) |
| 베타 | 외부 테스트 유저 | `1.0.2-beta.N` | `app-v1.0.2-beta.N` 태그 | **Pre-release** (+ `beta.yml`) | 새 베타와 정식 중 높은 쪽 |
| 정식 | 모든 사용자 | `1.0.2` | `app-v1.0.2` 태그 (main) | Release (Latest, `latest.yml` + `beta.yml`) | 정식만 |

- Git 은 `main` 하나에 태그로 배포합니다 (트렁크 기반). 베타용 브랜치는 따로 두지 않습니다.
- `app/VERSION` 은 늘 **다음 정식 번호**를 둡니다. 베타 태그는 `app-v<VERSION>-beta.N` 이어야 합니다.
- SemVer 에서 `1.0.2-beta.3 < 1.0.2` 이므로 베타 유저가 정식으로 자연스럽게 넘어갑니다. 정식 번호는 그 전 베타의 번호와 같거나 높게 냅니다.
- 앱은 **하나**(MultiCode, `ai.opencode.desktop`)입니다. 공식 OpenCode 의 `OPENCODE_CHANNEL=beta` 는 "MultiCode Beta" 라는 별도 앱(앱 ID·설치 폴더·설정 폴더가 따로)이라 쓰지 않습니다. 쓰면 `connect.ps1` 의 앱 경로와 백그라운드 서비스 파일(`service.json`)을 다시 맞춰야 합니다.

## 바꿀 곳

1. **새 패치: 앱이 버전으로 채널을 고름** — `packages/gui-plugins/src/updater/platform.ts`
   - 지금은 `updateClient.channel = "latest"`, `allowPrerelease = false` 고정.
   - `app.getVersion()` 에 `-beta` 가 있으면 `channel = "beta"`, `allowPrerelease = true`. 아니면 지금 그대로.
2. **패치 0003 수정: 채널 파일 생성** — `packages/desktop/electron-builder.config.ts`
   - GitHub `publish` 설정에 `generateUpdatesFilesForAllChannels: true` 를 더해, 정식 빌드도 `latest.yml` 과 함께 `beta.yml` 을 만들게 함 (베타 유저가 정식을 받도록).
   - 베타 빌드(`-beta.N`)는 electron-builder 가 버전에서 채널을 읽어 `beta.yml` 을 만듦 (기본 동작).
3. **워크플로** — `.github/workflows/build-app.yml`
   - 버전 단계: 태그가 `app-v<VERSION>` 이거나 `app-v<VERSION>-beta.<N>` 이면 통과, 빌드 버전은 태그의 버전.
   - Publish release: 올리는 파일을 `latest.yml` → `dist/*.yml` 로. 태그에 `-` 가 있으면 `prerelease: true`, `make_latest: false`.
   - (선택) 베타 릴리스에 `MultiCode-test-<버전>.zip` (connect 스크립트·`site.txt`·`install-*.ps1`·`config/`·`사용법.txt`·설치 파일) 을 같이 올림. 이때 `사용법.txt` 를 저장소로 옮김 (지금은 git 밖 `deploy/` 에만 있음).
4. **`connect.ps1`** (선택) — 지금은 앱이 없을 때만 설치. 베타부터는 앱이 스스로 업데이트하므로 꼭 필요하지 않음.
5. **문서** — `app/README.md` 배포 순서, 테스트 유저 `사용법.txt` 에 "업데이트 알림이 뜨면 설치".

GitHub 저장소 설정은 바꿀 것이 없습니다 (공개 저장소라 토큰 불필요).

## 배포 순서 (구현 후)

```bash
# 베타
git tag app-v1.0.2-beta.1 && git push origin app-v1.0.2-beta.1   # → Pre-release, 베타 앱에 알림
# 정식 (main, app/VERSION = 1.0.2)
git tag app-v1.0.2 && git push origin app-v1.0.2                 # → Latest, 모든 앱에 알림
```

## 옮겨 가기

- 지금 zip 으로 나간 1.0.x 는 정식 채널 앱이라 베타를 받지 않습니다. 첫 베타 설치 파일을 한 번은 zip 으로 다시 전달해야 하고, 그 뒤부터 자동입니다.
- 그 전까지 테스트 유저는 정식 릴리스가 나오면 업데이트 알림을 받습니다 (괜찮다고 결정함, 2026-12-10).

## 구현 후 점검할 것 (RTX)

electron-updater 의 GitHub 처리 방식에 달린 부분이라 실제로 확인합니다. 확인용 릴리스는 끝나고 지웁니다.

1. `1.0.2-beta.1` 설치 → `1.0.2-beta.2` Pre-release 를 올리면 알림이 뜨고 설치되는지.
2. 정식 `1.0.x` 앱은 같은 Pre-release 에 알림이 **안** 뜨는지.
3. 정식 `1.0.2` 를 올리면 베타 앱이 정식으로 넘어가는지.
4. 앱 로그의 `auto updater configured` 줄에 `channel`·`allowPrerelease` 가 버전에 맞게 찍히는지.
