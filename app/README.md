# MultiCode 데스크톱 앱

공식 OpenCode 데스크톱 앱(MIT)에 MultiCode용 변경을 얹어 빌드합니다. 소스 전체를 복사하지 않고, `UPSTREAM`에 적힌 공식 버전 위에 `patches/`의 패치를 적용하는 방식이라 공식 버전을 올리기 쉽습니다.

## 바뀐 점

| 패치 | 내용 |
| --- | --- |
| 0001 | 입력창 아래에 **이미지 만들기**, **영상 만들기** 버튼. 누르면 `/image `, `/video `가 입력창에 들어갑니다. 해당 명령이 없는 PC에서는 버튼이 숨겨집니다. |
| 0002 | 설정 → 프로바이더 맨 위에 **LiteLLM 게이트웨이** 항목. 주소는 전역 `opencode.json`의 LiteLLM 프로바이더에 저장되고, API 키는 설정 파일이 아니라 OpenCode 자격 증명 저장소에 저장됩니다. |
| 0003 | 설치된 앱의 자동 업데이트를 opencode.ai 대신 이 저장소의 GitHub 릴리스에서 받습니다. |
| 0004 | Windows setup 에 휴대용 파이썬(`runtime/`)을 넣습니다. 앱이 켜질 때 `%LOCALAPPDATA%\MultiCode\bin\mc-python` 을 만들고 그 폴더를 PATH 에 넣으므로, 파이썬이 없는 PC 에서도 문서·데이터 스킬이 바로 동작합니다. |

좌측 세션 히스토리 사이드바는 공식 앱에 이미 있습니다. `Ctrl+Shift+B` 또는 보기 → 사이드바 표시/숨기기.

## 빌드와 릴리스

- 빌드 때 `runtime/build-python.sh` 로 파이썬 묶음을 만들어 앱 리소스(`resources\python`)에 넣고, 같은 zip 도 릴리스에 함께 올립니다.
- `app/`을 고친 PR을 올리면 GitHub Actions(`build-app`)가 Windows 설치 파일을 만들어 실행 결과의 Artifacts에 올립니다.
- `app-v2.4.6-1` 같은 태그를 푸시하면 같은 빌드를 GitHub 릴리스로 올리고, 설치된 앱은 그 릴리스로 업데이트됩니다.
- 공식 버전을 올리려면 `UPSTREAM`의 태그를 바꾸고 패치가 그대로 적용되는지 확인합니다.

## 알아 둘 점

- 코드 서명이 없어서 처음 설치할 때 Windows SmartScreen 경고가 뜹니다. "추가 정보 → 실행"으로 설치합니다.
- 공식 OpenCode와 같은 앱 이름과 ID를 쓰므로, 공식 앱을 지우고 이 앱을 설치합니다. 같은 앱 ID라서 대화 기록과 설정을 그대로 이어 쓸 것으로 보지만, 첫 설치 때 확인이 필요합니다.
