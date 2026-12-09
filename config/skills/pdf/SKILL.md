---
name: pdf
description: PDF 파일의 글자를 뽑아 읽고 요약하거나, 여러 PDF 를 합치거나 페이지를 나눌 때 사용. pypdf 로 작업한다.
---

# PDF 읽기 / 합치기 / 나누기

- 스크립트는 `generated/` 에 저장하고 `mc-python 경로` 로 실행한다.
- 라이브러리는 mc-python 에 들어 있다. `mc-python` 명령이 없다고 나오면 사용자에게 MultiCode 설치(install.cmd)를 다시 실행하라고 안내한다.
- 스캔한 이미지 PDF 는 글자가 안 나온다. 그 경우 사용자에게 그렇다고 알린다.

```python
from pypdf import PdfReader
r = PdfReader("파일.pdf")
for i, p in enumerate(r.pages, 1):
    print(f"--- {i}쪽"); print(p.extract_text())
```

```python
from pypdf import PdfWriter
from pathlib import Path
w = PdfWriter()
for f in ["a.pdf", "b.pdf"]: w.append(f)
Path("generated").mkdir(exist_ok=True)
w.write("generated/합본.pdf")
```

길면 쪽 단위로 나눠 읽고, 요약할 때는 쪽 번호를 같이 적는다.
