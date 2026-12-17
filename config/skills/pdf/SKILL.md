---
name: pdf
description: PDF 파일의 글자·표를 뽑아 읽고 요약하거나, 표를 엑셀로 옮기거나, 스캔한 PDF 를 읽거나, 여러 PDF 를 합치거나 페이지를 나눌 때 사용. pypdfium2·pdfplumber·pypdf 와 게이트웨이의 그림 읽기(read_image)로 작업한다.
---

# PDF 읽기 / 표 뽑기 / 스캔본 / 합치기·나누기

- 스크립트와 쪽 그림 같은 중간 파일은 스크립트 폴더에 저장하고 `mc-python "<스크립트 폴더>\이름.py"` 로 실행한다. (스크립트 폴더는 환경 정보의 `Scripts folder for this conversation` 경로로, 사용자에게 안 보인다. 작업 폴더에서 실행하므로 결과는 `generated/…` 로 저장한다. 고칠 때는 같은 스크립트를 고친다) 라이브러리는 mc-python 에 들어 있다. `mc-python` 이 없다고 나오면 다시 설치하라고 하지 말고 `& "$env:LOCALAPPDATA\Programs\MoruDesk\resources\python\python.exe"` 로 실행한다.
- 워드·엑셀·파워포인트·한글 파일을 PDF 로 저장할 때는 `mc-python -m mc_convert "원본" .pdf` 를 실행한다(그 PC 의 오피스·한글로 저장). `[안 됨]` 이 나오면 그 안내를 사용자에게 그대로 전한다.
- 길면 쪽 단위로 나눠 읽고, 요약·인용할 때는 쪽 번호를 같이 적는다.

## 1. 먼저 글자가 있는 PDF 인지 본다 (빠름)
```python
import pypdfium2 as pdfium
pdf = pdfium.PdfDocument(r"C:\자료\보고서.pdf")
print("쪽 수:", len(pdf))
empty = []
for i in range(len(pdf)):
    text = pdf[i].get_textpage().get_text_range()
    if len(text.strip()) < 20:
        empty.append(i + 1)
print("글자가 거의 없는 쪽(스캔본일 가능성):", empty[:50])
```
- 글자가 나오면 → 2(글자) 또는 3(표).
- 글자가 거의 없는 쪽 → 4(스캔본: 그림으로 읽기).

## 2. 글자 뽑기
```python
import pypdfium2 as pdfium
from pathlib import Path
pdf = pdfium.PdfDocument(r"C:\자료\보고서.pdf")
out = []
for i in range(len(pdf)):
    out.append(f"--- {i + 1}쪽\n" + pdf[i].get_textpage().get_text_range())
Path("generated").mkdir(exist_ok=True)
Path("generated/보고서_본문.txt").write_text("\n".join(out), encoding="utf-8")
print("\n".join(out)[:3000])     # 앞부분만 확인
```
글이 길면 파일로 저장한 뒤 필요한 쪽만 읽는다.

## 3. 표 뽑기 → 엑셀
선이 그어진 표는 pdfplumber 가 잘 뽑는다.
```python
import pdfplumber, pandas as pd
from pathlib import Path
tables = []
with pdfplumber.open(r"C:\자료\예산.pdf") as pdf:
    for no, page in enumerate(pdf.pages, 1):
        for t in page.extract_tables():
            if t and len(t) > 1:
                df = pd.DataFrame(t[1:], columns=[str(c or f"열{j+1}").replace("\n", " ") for j, c in enumerate(t[0])])
                df.insert(0, "쪽", no)
                tables.append(df)
print("표", len(tables), "개")
Path("generated").mkdir(exist_ok=True)
with pd.ExcelWriter("generated/예산_표.xlsx") as w:
    for k, df in enumerate(tables, 1):
        df.to_excel(w, sheet_name=f"표{k}", index=False)
```
- 선이 없는 표: `page.extract_tables({"vertical_strategy": "text", "horizontal_strategy": "text"})`.
- 병합된 칸은 빈 값(None)으로 나온다 → data-analysis 스킬의 `mc.fill_merged` 로 채운다. 숫자는 `mc.to_number`.
- 뽑은 표의 칸이 어긋나거나(열이 밀림), 한 칸에 여러 값이 붙어 나오면 그 쪽만 4 의 방법으로 다시 읽는다.

## 4. 스캔본·복잡한 표 → 그림으로 읽기 (read_image)
글자가 없는 쪽이나 3 으로 잘 안 뽑히는 표는, 그 쪽만 PNG 로 바꿔 media 도구의 **read_image** 로 읽는다 (사내 게이트웨이의 그림을 보는 모델이 읽음).
```python
import pypdfium2 as pdfium
from pathlib import Path
pdf = pdfium.PdfDocument(r"C:\자료\스캔.pdf")
작업 = Path(__file__).parent                       # 쪽 그림은 중간 파일이라 스크립트 폴더에
for no in [3, 4]:                                   # 읽을 쪽 번호
    img = pdf[no - 1].render(scale=200 / 72).to_pil()   # 200dpi
    path = 작업 / f"스캔_{no}쪽.png"
    img.save(path)
    print(path)
```
그다음 쪽마다 `read_image` 도구에 출력된 절대 경로를 넣는다. 질문을 생략하면 글자와 표를 그대로(표는 마크다운 표로) 옮겨 준다. 특정 내용만 필요하면 question 에 적는다 (예: "합계 행의 금액만").
- 읽은 글은 `.md` 파일로도 저장되고, 도구가 그 경로를 알려 준다 (스크립트 폴더의 그림이면 그 옆 `스캔_1쪽.md`). 큰 그림은 도구가 알아서 줄여 보낸다.
- 표를 엑셀로 옮길 때는 숫자를 스크립트에 손으로 옮겨 적지 말고 그 `.md` 를 읽는다:
```python
import sys, os
sys.path.insert(0, os.path.join(os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config"), "opencode", "skills", "data-analysis"))
import mc_data as mc
from pathlib import Path
작업 = Path(__file__).parent                                # 이 스크립트도 스크립트 폴더에 있다
df = mc.from_markdown(작업 / "스캔_1쪽.md")          # 첫 번째 표. 숫자 열은 숫자로 ("(30,000)"·"△5,000" = 음수)
본문 = mc.drop_total_rows(df)                             # 합계 행 빼고
mc.check_total("매출", df.loc[mc.total_rows(df), "매출"].sum(), 본문["매출"].sum())  # 표의 합계와 맞는지
mc.save(df, "스캔_1쪽_표.xlsx")
```
- 시간 초과로 실패하면 한 번 더 시도한다 (게이트웨이가 바쁠 때가 있다).
- 한 번에 한 쪽씩. 쪽이 많으면 필요한 쪽만 고르고, 몇 쪽을 읽었는지 사용자에게 알린다.
- 숫자가 중요한 표는 읽은 결과의 합계를 다시 계산해 맞는지 확인한다. 안 맞거나 [불명확] 이 있으면 그렇다고 알린다.
- read_image 가 "그림을 읽을 수 있는 모델이 없다" 고 하면, 이 PC 에서는 스캔본을 읽을 수 없다고 알린다.

## 합치기 / 나누기 / 쪽 고르기 (pypdf)
```python
from pypdf import PdfWriter
from pathlib import Path
w = PdfWriter()
for f in ["a.pdf", "b.pdf"]:
    w.append(f)
Path("generated").mkdir(exist_ok=True)
w.write("generated/합본.pdf")
```
```python
from pypdf import PdfReader, PdfWriter
r = PdfReader("원본.pdf")
w = PdfWriter()
for no in [1, 3, 5]:          # 쪽 번호
    w.add_page(r.pages[no - 1])
w.write("generated/일부.pdf")
```
