#!/usr/bin/env bash
# Windows 용 휴대용 파이썬 묶음(multicode-python-win64.zip)을 만듭니다.
# 공식 embeddable 파이썬 + runtime/requirements.txt 의 라이브러리(윈도우용 wheel)를 한 폴더에 넣어 압축합니다.
# 어느 OS 에서나 실행됩니다(파이썬 3 과 pip, curl 필요. 파이썬 명령은 PYTHON 으로 바꿀 수 있음).  사용: runtime/build-python.sh [출력폴더]
set -euo pipefail

PY_VERSION="${PY_VERSION:-3.12.10}"
py="${PYTHON:-python3}"
here="$(cd "$(dirname "$0")" && pwd)"
out="$(mkdir -p "${1:-$here/dist}" && cd "${1:-$here/dist}" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

tag="${PY_VERSION//./}"; tag="${tag:0:3}"   # 3.12.10 -> 312
root="$work/python"
mkdir -p "$root"

echo "==> embeddable Python $PY_VERSION"
curl -fsSL -o "$work/embed.zip" "https://www.python.org/ftp/python/$PY_VERSION/python-$PY_VERSION-embed-amd64.zip"
"$py" -m zipfile -e "$work/embed.zip" "$root"

# ._pth: 표준 라이브러리 + site-packages, 그리고 site 모듈 사용
cat > "$root/python$tag._pth" <<PTH
python$tag.zip
.
Lib\\site-packages
import site
PTH

echo "==> libraries (win_amd64 wheels)"
"$py" -m pip install --quiet --disable-pip-version-check --no-compile \
  --target "$root/Lib/site-packages" \
  --platform win_amd64 --python-version "${PY_VERSION%.*}" --implementation cp --only-binary=:all: \
  -r "$here/requirements.txt"
# pip 가 만든 실행 파일(.exe 런처)은 경로가 고정돼 있어 쓸 수 없으므로 지운다. 필요하면 python -m 으로 실행한다.
rm -rf "$root/Lib/site-packages/bin"

# 런타임 버전 = 파이썬 버전 + 라이브러리 목록의 해시. 설치 스크립트가 이 값으로 새로 풀지 결정한다.
hash="$( (echo "$PY_VERSION"; grep -v '^#' "$here/requirements.txt" | tr -d '\r') | "$py" -c 'import sys,hashlib; print(hashlib.sha256(sys.stdin.buffer.read()).hexdigest()[:12])')"
version="py$PY_VERSION-$hash"
echo "$version" > "$root/multicode-runtime.txt"

rm -f "$out/multicode-python-win64.zip"
(cd "$root" && "$py" -m zipfile -c "$out/multicode-python-win64.zip" *)
echo "$version" > "$out/multicode-python-win64.version"
echo "==> $out/multicode-python-win64.zip ($(du -h "$out/multicode-python-win64.zip" | cut -f1), $version)"
