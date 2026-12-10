---
name: office-xlsx
description: 엑셀(.xlsx) 파일을 읽어 정리·집계하거나, 서식 있는 새 엑셀 표를 만들 때 사용. openpyxl / pandas 로 작업한다. 큰 CSV·데이터 분석은 data-analysis 스킬.
---

# 엑셀 읽기 / 집계 / 만들기

- 계산은 머릿속으로 하지 말고 반드시 파이썬으로 실제 실행해서 숫자를 얻는다.
- 스크립트는 `generated/` 에 저장하고 `mc-python 경로` 로 실행한다.
- 라이브러리는 mc-python 에 들어 있다. `mc-python` 명령이 없다고 나오면 사용자에게 MultiCode 설치(install.cmd)를 다시 실행하라고 안내한다.
- CSV 이거나 파일이 크면(수만 행 이상, 10MB 이상) data-analysis 스킬의 방법을 따른다.
- 스캔 PDF·그림을 read_image 로 읽어 생긴 `generated/<그림 이름>.md` 의 표는 직접 해석하지 말고 data-analysis 의 `mc.from_markdown(".md 경로")` 로 읽는다 (read_image 결과에 붙은 코드를 그대로 쓴다). 구분선·합계 행·`(30,000)`·`△5,000` 음수를 알아서 처리한다.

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
