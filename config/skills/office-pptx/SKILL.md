---
name: office-pptx
description: 파워포인트(.pptx) 발표자료를 새로 만들거나 기존 파일의 내용을 읽고 고칠 때 사용. python-pptx 로 작업한다.
---

# 파워포인트 만들기 / 고치기

- 다른 형식으로 바꾸기(PDF, 예전 .ppt → .pptx)는 코드를 짜지 말고 `mc-python -m mc_convert "원본" .pdf` (결과 확장자만 바꾼다: .pdf, .pptx) 를 실행한다. `[안 됨]` 이 나오면 그 안내를 사용자에게 그대로 전한다.
1. 먼저 슬라이드 구성(제목 + 슬라이드별 제목과 3~5개 핵심 문장)을 짧게 정리해 사용자에게 보여준다. 사용자가 이미 내용을 줬으면 바로 진행한다.
2. 아래 형태의 파이썬 스크립트를 스크립트 폴더에 `make_pptx.py` 로 저장하고 `mc-python "<스크립트 폴더>\make_pptx.py"` 로 실행한다. (스크립트 폴더는 환경 정보의 `Scripts folder for this conversation` 경로로, 사용자에게 안 보인다. 작업 폴더에서 실행하므로 결과는 `generated/…` 로 저장한다. 고칠 때는 같은 스크립트를 고친다)
3. 결과 파일 경로를 알려준다. 실패하면 오류를 읽고 고쳐서 다시 실행한다.
   - 라이브러리는 mc-python 에 들어 있다. `mc-python` 명령이 없다고 나오면 다시 설치하라고 하지 말고 `& "$env:LOCALAPPDATA\Programs\MoruDesk\resources\python\python.exe"` 로 실행한다.

```python
from pptx import Presentation
from pptx.util import Pt
from pathlib import Path

slides = [
    ("발표 제목", ["부제목 또는 작성자"]),
    ("슬라이드 제목", ["핵심 문장 1", "핵심 문장 2", "핵심 문장 3"]),
]

prs = Presentation()                       # 템플릿이 있으면 Presentation("템플릿.pptx")
for i, (title, bullets) in enumerate(slides):
    layout = prs.slide_layouts[0 if i == 0 else 1]   # 0: 표지, 1: 제목+내용
    s = prs.slides.add_slide(layout)
    s.shapes.title.text = title
    body = s.placeholders[1].text_frame
    body.text = bullets[0] if bullets else ""
    for b in bullets[1:]:
        p = body.add_paragraph(); p.text = b; p.font.size = Pt(20)

out = Path("generated"); out.mkdir(exist_ok=True)
prs.save(out / "발표자료.pptx")
print((out / "발표자료.pptx").resolve())
```

## 기존 파일 읽기
```python
from pptx import Presentation
for n, s in enumerate(Presentation("파일.pptx").slides, 1):
    print(f"--- {n}")
    for sh in s.shapes:
        if sh.has_text_frame: print(sh.text_frame.text)
```
고칠 때는 원본을 덮어쓰지 말고 `generated/` 에 새 이름으로 저장한다.
