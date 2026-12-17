---
name: office-docx
description: 워드(.docx) 문서(보고서, 기안문, 회의록, 안내문 등)를 새로 만들거나 기존 워드 파일 내용을 읽고 고칠 때 사용. python-docx 로 작업한다.
---

# 워드 문서 만들기 / 읽기

- 스크립트는 스크립트 폴더에 `make_docx.py` 로 저장하고 `mc-python "<스크립트 폴더>\make_docx.py"` 로 실행한다. (스크립트 폴더는 환경 정보의 `Scripts folder for this conversation` 경로로, 사용자에게 안 보인다. 작업 폴더에서 실행하므로 결과는 `generated/…` 로 저장한다. 고칠 때는 같은 스크립트를 고친다)
- 다른 형식으로 바꾸기(한글 .hwpx, PDF, 예전 .doc → .docx)는 코드를 짜지 말고 `mc-python -m mc_convert "원본" .hwpx` (결과 확장자만 바꾼다: .hwpx, .pdf, .docx) 를 실행한다. `[안 됨]` 이 나오면 그 안내를 사용자에게 그대로 전한다.
- 라이브러리는 mc-python 에 들어 있다. `mc-python` 명령이 없다고 나오면 다시 설치하라고 하지 말고 `& "$env:LOCALAPPDATA\Programs\MoruDesk\resources\python\python.exe"` 로 실행한다.

## 만들기
```python
from docx import Document
from docx.shared import Pt
from pathlib import Path

doc = Document()
doc.styles["Normal"].font.name = "맑은 고딕"
doc.styles["Normal"].font.size = Pt(11)
doc.add_heading("문서 제목", level=0)
doc.add_heading("1. 개요", level=1)
doc.add_paragraph("본문 문장.")
for item in ["항목 1", "항목 2"]:
    doc.add_paragraph(item, style="List Bullet")
t = doc.add_table(rows=1, cols=3); t.style = "Table Grid"
for c, h in zip(t.rows[0].cells, ["구분", "내용", "비고"]): c.text = h

Path("generated").mkdir(exist_ok=True)
doc.save("generated/문서.docx")
```

## 읽기
```python
from docx import Document
d = Document("파일.docx")
print("\n".join(p.text for p in d.paragraphs))
for t in d.tables:
    for r in t.rows: print(" | ".join(c.text for c in r.cells))
```
원본은 덮어쓰지 말고 `generated/` 에 새 이름으로 저장한다.
