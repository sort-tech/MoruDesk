---
name: office-xlsx
description: 엑셀(.xlsx) 또는 CSV 파일을 읽어 정리·집계·분석하거나, 새 엑셀 표를 만들 때 사용. openpyxl / pandas 로 작업한다.
---

# 엑셀 읽기 / 집계 / 만들기

- 계산은 머릿속으로 하지 말고 반드시 파이썬으로 실제 실행해서 숫자를 얻는다.
- 스크립트는 `generated/` 에 저장하고 `python 경로` 로 실행한다.
- `No module named ...` 이면 사용자에게 확인받고 `python -m pip install --user openpyxl pandas` 실행.

## 읽고 요약
```python
import pandas as pd
df = pd.read_excel("파일.xlsx", sheet_name=None)   # 모든 시트 (CSV 는 pd.read_csv)
for name, sheet in df.items():
    print("== 시트:", name, sheet.shape)
    print(sheet.head(10).to_string())
```

## 집계해서 새 파일로 저장
```python
import pandas as pd
from pathlib import Path
df = pd.read_excel("파일.xlsx")
summary = df.groupby("부서")["금액"].agg(["count", "sum", "mean"]).reset_index()
Path("generated").mkdir(exist_ok=True)
with pd.ExcelWriter("generated/집계결과.xlsx") as w:
    df.to_excel(w, sheet_name="원본", index=False)
    summary.to_excel(w, sheet_name="집계", index=False)
```

## 서식이 필요한 새 표
openpyxl 로 머리글 굵게(`Font(bold=True)`), 열 너비(`ws.column_dimensions['A'].width = 20`), 숫자 형식(`cell.number_format = '#,##0'`)을 지정한다.
원본은 덮어쓰지 말고 `generated/` 에 저장한 뒤 경로와 핵심 숫자를 알려준다.
