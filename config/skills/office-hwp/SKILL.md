---
name: office-hwp
description: 한글(아래아한글) 문서(.hwp, .hwpx — 공문, 기안문, 보고서, 확인서, 신청서 양식 등)를 새로 만들거나, 내용을 읽거나, 고치거나, HWP↔HWPX 로 바꾸거나, 워드(.docx)로 바꿀 때 사용. 한글 프로그램 없이 python-hwpx 로 작업하고, 한글이 설치된 윈도우 PC 에서만 한글을 직접 조종하는 방법을 덧붙인다.
---

# 한글 문서 만들기 / 읽기 / 고치기

- 스크립트는 `generated/make_hwp.py` 처럼 저장하고 `mc-python generated/make_hwp.py` 로 실행한다.
- 라이브러리(`hwpx`)는 mc-python 에 들어 있다. `mc-python` 명령이 없다고 나오면 사용자에게 MoruDesk 설치(install.cmd)를 다시 실행하라고 안내한다.
- 원본은 덮어쓰지 말고 `generated/` 에 새 이름으로 저장한다.

## 어떤 방법을 쓸까
| 할 일 | 방법 |
|---|---|
| 새 문서 만들기, 읽기, 글자·표·누름틀 고치기 | **1. python-hwpx** (기본, 한글 없어도 됨) |
| 예전 `.hwp` 읽기 | 1번 — `HwpxDocument.open("파일.hwp")` 가 그대로 읽는다 |
| `.hwp` → `.hwpx` 로 바꾸기 | 1번 — `.hwp` 를 열어 `.hwpx` 로 저장 (모양·표·그림 유지) |
| 한글 → 워드(`.docx`)로 바꾸기 | 1번 — 아래 "한글 → 워드" 스크립트 (본문과 표, 합친 칸 유지) |
| 결과를 `.hwp` 로 저장 | 1번의 `format="hwp"` (실험 기능). 꼭 `.hwpx` 사본도 함께 저장 |
| PDF 로 저장, 한글 화면에서 직접 작업 | **2. 한글 직접 조종** (한글이 설치된 윈도우 PC 만) |

결과는 기본으로 **`.hwpx`** 로 저장한다. 한글 2014 이후 버전은 모두 연다. 사용자가 `.hwp` 를 원할 때만 `.hwp` 도 만든다.

## 1. python-hwpx

### 만들기
```python
from pathlib import Path
from hwpx import HwpxDocument

doc = HwpxDocument.new()
st = doc.styles
st.ensure_font("맑은 고딕")
title = st.ensure_run(bold=True, size=18, font="맑은 고딕")   # 글자 모양 id
h1 = st.ensure_run(bold=True, size=13, font="맑은 고딕")
body = st.ensure_run(size=11, font="맑은 고딕")
head = st.ensure_run(bold=True, size=10, font="맑은 고딕")
center = st.ensure_paragraph_format(alignment="CENTER")       # 문단 모양 id
left = st.ensure_paragraph_format(alignment="LEFT")

# 새 문단은 앞 문단의 모양을 이어받으므로 문단마다 정렬(para_pr_id_ref)을 꼭 준다.
doc.add_paragraph("2026년 4분기 업무 보고", char_pr_id_ref=title, para_pr_id_ref=center)
doc.add_paragraph("작성: 운영팀 / 날짜: 2026-12-10", char_pr_id_ref=body, para_pr_id_ref=left)
doc.add_paragraph("1. 주요 성과", char_pr_id_ref=h1, para_pr_id_ref=left)

rows = [["항목", "목표", "실적"], ["매출", "100억", "112억"], ["신규 고객", "50", "63"]]
t = doc.add_table(len(rows), len(rows[0]))
for r, row in enumerate(rows):
    for c, v in enumerate(row):
        t.cell(r, c).text = v
for c in range(len(rows[0])):                                 # 머리글 줄 굵게
    for run in t.cell(0, c).paragraphs[0].runs:
        run.char_pr_id_ref = head

for item in ["신규 서비스 출시", "고객 지원 체계 개선"]:
    doc.add_paragraph("• " + item, char_pr_id_ref=body, para_pr_id_ref=left)

# 그림: doc.add_picture(Path("chart.png").read_bytes(), "png", width_mm=120, height_mm=70)

Path("generated").mkdir(exist_ok=True)
doc.save("generated/보고서.hwpx")
# doc.save("generated/보고서.hwp", format="hwp")   # .hwp 가 필요할 때만
```
- 제목에 `add_heading` 을 쓰면 한글의 "개요 1" 이 되어 번호(1.)가 붙고 글자가 작다. 위처럼 글자 모양을 직접 준다.
- `.hwp` 저장은 같은 이름 파일이 있으면 거절한다. 다른 이름으로 저장한다.

### 읽기 (.hwp 와 .hwpx 모두)
```python
import sys
from hwpx import HwpxDocument

doc = HwpxDocument.open(sys.argv[1])
print(doc.text.plain())                       # 본문 전체 (표는 탭으로 구분)
for i, t in enumerate(doc.tables):
    print(f"[표 {i + 1}] {t.row_count}x{t.column_count}")
    for r in range(t.row_count):
        print(" | ".join(t.cell(r, c).text for c in range(t.column_count)))
```
- 긴 문서는 전체를 출력하지 말고 앞부분이나 필요한 표만 출력해 확인한다.
- `.hwp` 를 열면 변환 경고(Hwp5ConversionWarning)가 나올 수 있다. 내용은 정상이다.

### 고치기
```python
from hwpx import HwpxDocument

doc = HwpxDocument.open("원본.hwpx")             # .hwp 도 됨
n = doc.text.replace("운영팀", "전략기획팀", everywhere=True)   # 표 칸·머리말까지 모두 바꾸기
doc.tables[0].cell(1, 2).text = "120억"           # 표 칸 값
doc.fields.fill_many({"성명": "홍길동", "날짜": "2026-12-10"})  # 양식의 누름틀 채우기
doc.save("generated/원본-수정.hwpx")
print("바꾼 곳:", n)
```
- 양식 문서에 어떤 누름틀이 있는지는 `print([f.name for f in doc.fields.all])` 로 먼저 본다.
- 바꾼 뒤 `HwpxDocument.open(...)` 으로 다시 열어 `doc.text.plain()` 으로 결과를 확인한다.

### HWP → HWPX 변환
```python
from hwpx import HwpxDocument
HwpxDocument.open("예전문서.hwp").save("generated/예전문서.hwpx")
```

### 한글 → 워드(.docx)
아래를 `generated/hwp_to_docx.py` 로 저장하고 `mc-python generated/hwp_to_docx.py "원본.hwp"` 로 **직접 실행**한다. `.hwpx` 도 된다. 결과는 `generated/원본이름.docx`.
```python
import sys
from pathlib import Path
from hwpx import HwpxDocument
from docx import Document

src = Path(sys.argv[1])
hw = HwpxDocument.open(str(src))            # .hwp 도 그대로 열린다
out = Document()
for p in hw.paragraphs:                      # 본문 순서대로
    if p.text.strip():
        out.add_paragraph(p.text)
    for t in p.tables:                       # 이 문단 안에 있는 표
        w = out.add_table(rows=t.row_count, cols=t.column_count)
        w.style = "Table Grid"
        for g in t.iter_grid():
            if not g.is_anchor:              # 합친 칸은 첫 칸에서 한 번만
                continue
            (r, c), (rs, cs) = g.anchor, g.span
            cell = w.cell(r, c)
            if rs > 1 or cs > 1:
                cell = cell.merge(w.cell(r + rs - 1, c + cs - 1))
            cell.text = g.cell.text
Path("generated").mkdir(exist_ok=True)
dst = Path("generated") / (src.stem + ".docx")
out.save(dst)
print("저장:", dst.resolve(), "| 문단", len(out.paragraphs), "| 표", len(out.tables))
```
- 글자와 표 내용, 합친 칸은 옮겨지고 글꼴·크기·색 같은 모양은 워드 기본으로 바뀐다. 모양까지 그대로 필요하면 한글에서 "다른 이름으로 저장 → Word 문서" 를 하라고 안내한다.
- 끝나면 표가 몇 개 옮겨졌는지 출력 결과로 확인하고 경로를 알려준다.

## 2. 한글 직접 조종 (한글이 설치된 윈도우 PC 만)
PDF 로 저장하거나, 사용자가 보는 한글 화면에서 작업해야 할 때만 쓴다. 한글 창이 실제로 열리므로 먼저 사용자에게 알리고, 작업 중에는 그 한글 창을 건드리지 말라고 말한다.

```python
import sys
from pathlib import Path
import win32com.client as win32

src = str(Path(sys.argv[1]).resolve())
out = str(Path("generated/결과.pdf").resolve())

hwp = win32.Dispatch("HWPFrame.HwpObject")      # 실패하면 이 PC 에 한글이 없는 것 → 1번 방법으로
hwp.XHwpWindows.Item(0).Visible = True
hwp.RegisterModule("FilePathCheckDLL", "FilePathCheckerModule")
hwp.Open(src, "", "forceopen:true")

# 누름틀 채우기
# hwp.PutFieldText("성명", "홍길동")

# 모두 바꾸기
act, ps = hwp.HAction, hwp.HParameterSet.HFindReplace
act.GetDefault("AllReplace", ps.HSet)
ps.FindString, ps.ReplaceString = "운영팀", "전략기획팀"
ps.IgnoreMessage = 1
act.Execute("AllReplace", ps.HSet)

Path(out).parent.mkdir(exist_ok=True)
hwp.SaveAs(out, "PDF")                            # 한글 파일은 "HWP" 또는 "HWPX"
hwp.Quit()
```
- 처음 실행할 때 한글이 "파일 접근 허용" 창을 띄우면 사용자에게 **모두 허용**을 누르라고 안내한다.
- 이 방법이 안 되면(한글 없음, 오류) 1번으로 하고, PDF 는 사용자가 한글에서 직접 "PDF로 저장하기" 하도록 안내한다.
