"""MoruDesk 브라우저 연결: browse(MIT) 확장을 MoruDesk 이름·아이콘으로 바꿔 폴더로 만든다.

사용: python build.py <출력 폴더>
결과: <출력 폴더>/extension/ (크롬·엣지에서 '압축해제된 확장 프로그램 로드'로 넣는 폴더)
      <출력 폴더>/guide.html (그 방법을 보여 주는 안내 페이지)

- 확장은 browse 의 GitHub 릴리즈 zip 을 받아 SHA-256 을 확인한 뒤 고친다. 버전을 올릴 때는 VERSION 과 SHA256 을
  함께 바꾸고, install-browser.ps1 의 browse 프로그램 버전도 같은 값으로 맞춘다.
- manifest 의 key 는 우리 공개키다. 크롬·엣지는 이 키로 확장 ID 를 정하므로 어느 PC 에서나 ID 가 EXTENSION_ID 로
  같다. 폴더로 넣는 확장은 서명하지 않으므로 개인키는 필요 없다.
- 표준 라이브러리만 쓴다 (CI 의 Windows 러너, Mac 어디서나).
"""

import hashlib
import io
import json
import shutil
import sys
import urllib.request
import zipfile
from base64 import b64decode
from pathlib import Path

VERSION = "0.5.1"
SHA256 = "49a592cd3c2c6131c332da08a496aa22f1eb4f50c978e0d29960d84f96560e42"
URL = f"https://github.com/anomalyco/browse/releases/download/v{VERSION}/browse-extension-{VERSION}.zip"

PUBLIC_KEY = (
    "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAt3CH8/APmuJmaQ2fz0HCVR04fedfaAEMOgIJ6NOqEtTsMh8pLtnYOUqgQf/idgizMWgx"
    "yOJAi4/cgKq5S9BiqK5gbBQEjSwcBNvIFA8Igtlmop7etZB4IXLey/p6p0b56nxaL+W7WYts5IUA8L10RQrSKNFVAQo3PIGWxUGKj8pdSJ3yjEVX"
    "JPtd4gWr/5jKfupp757pYH2SugCeaxj65l7cE4T+0UT5q7GcGJfXwwfvz+ht7t7TfWR7KeYm4wmgip0cd4t6j3HLh9Tlpfi5YXmj35ZpaFwNjEhZ"
    "6PnDgR56bpRAen9ijErnejOMzxIoxtetvMjx2BmKU9N0zflMxQIDAQAB"
)
# install-browser.ps1 과 app/packages/desktop/src/main/morudesk-browser-control-files.ts 에도 같은 값이 있다.
EXTENSION_ID = "kaphjpleglnogppghlofghngmenphkbb"

NAME = "MoruDesk 브라우저 연결"
TITLE = "MoruDesk 브라우저 연결 · 누르면 AI가 이 탭을 쓸 수 있습니다"
DESCRIPTION = "MoruDesk 의 AI가 이 브라우저에서 웹 작업을 하게 합니다. browse(MIT) 기반."

HERE = Path(__file__).resolve().parent

# 빌드된 파일 안의 문자열을 바꾼다. 원본이 바뀌어 한 곳에서 정확히 찾지 못하면 빌드를 멈춘다.
PATCHES = {
    "background.js": [
        ("OpenCode Browse · Click to let agents use this tab", TITLE),
        # 설치 직후 browse 의 첫 화면(다른 에이전트용 영문 안내)을 열지 않는다. 연결은 MoruDesk 가 이어서 한다.
        (
            "e.reason===`install`&&chrome.tabs.create({url:chrome.runtime.getURL(`onboarding.html?first-run`)})",
            "void e",
        ),
    ],
    "welcome.html": [("<title>browse</title>", f"<title>{NAME}</title>")],
    # 설치 때 browse 가 여는 짝짓기 주소(welcome.html#code=…)를 영문 첫 화면 대신 우리 한글 화면으로 (pages/connected.*)
    "assets/welcome-DoPKnGcG.js": [("location.replace(`onboarding.html${", "location.replace(`connected.html${")],
    "onboarding.html": [("· browse</title>", f"· {NAME}</title>")],
    "settings.html": [("· browse</title>", f"· {NAME}</title>")],
}


def extension_id(key: str) -> str:
    digest = hashlib.sha256(b64decode(key)).hexdigest()[:32]
    return digest.translate(str.maketrans("0123456789abcdef", "abcdefghijklmnop"))


def download() -> bytes:
    cache = HERE / f".cache/browse-extension-{VERSION}.zip"
    if cache.exists():
        data = cache.read_bytes()
    else:
        with urllib.request.urlopen(URL, timeout=120) as response:
            data = response.read()
    if hashlib.sha256(data).hexdigest() != SHA256:
        raise SystemExit(f"{URL} 의 내용이 예상과 달라 멈춥니다.")
    cache.parent.mkdir(exist_ok=True)
    cache.write_bytes(data)
    return data


def build(out: Path) -> None:
    if extension_id(PUBLIC_KEY) != EXTENSION_ID:
        raise SystemExit("PUBLIC_KEY 로 만든 확장 ID 가 EXTENSION_ID 와 다릅니다.")

    target = out / "extension"
    if target.exists():
        shutil.rmtree(target)
    target.mkdir(parents=True)
    with zipfile.ZipFile(io.BytesIO(download())) as archive:
        archive.extractall(target)

    for name, pairs in PATCHES.items():
        file = target / name
        text = file.read_text(encoding="utf-8")
        for old, new in pairs:
            if text.count(old) != 1:
                raise SystemExit(f"{name} 에서 바꿀 문구를 찾지 못했습니다: {old[:60]}")
            text = text.replace(old, new)
        file.write_text(text, encoding="utf-8")

    manifest_file = target / "manifest.json"
    manifest = json.loads(manifest_file.read_text(encoding="utf-8"))
    if manifest.get("version") != VERSION:
        raise SystemExit(f"manifest 버전이 {VERSION} 이 아닙니다: {manifest.get('version')}")
    manifest.update(name=NAME, description=DESCRIPTION, key=PUBLIC_KEY)
    manifest["action"]["default_title"] = TITLE
    manifest_file.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    for icon in (HERE / "icons").iterdir():
        shutil.copyfile(icon, target / "icons" / icon.name)
    for page in (HERE / "pages").iterdir():
        shutil.copyfile(page, target / page.name)
    shutil.copyfile(HERE / "LICENSE-browse.txt", target / "LICENSE-browse.txt")
    shutil.copyfile(HERE / "guide.html", out / "guide.html")
    print(f"{NAME} {VERSION} ({EXTENSION_ID}) -> {target}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("사용: python build.py <출력 폴더>")
    build(Path(sys.argv[1]).resolve())
