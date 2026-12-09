---
name: data-analysis
description: CSV·TSV·엑셀·JSON 같은 데이터 파일을 읽어 집계·필터·비교·통계·그래프를 만들 때 사용. 특히 파일이 커서(수만 행 이상, 수 MB 이상) 통째로 읽을 수 없을 때. 파이썬(pandas / duckdb)으로 처리한다.
---

# 데이터 분석 (큰 CSV 포함)

핵심: **파일을 통째로 읽지 않는다.** 구조만 보고 → 코드로 처리하고 → 결과만 읽는다.
숫자는 반드시 코드를 실행해서 얻는다. 눈으로 세거나 짐작하지 않는다.

## 순서
1. **구조 확인** — 아래 "미리보기" 스크립트를 실행해 열 이름, 행 수, 앞 5줄, 인코딩만 본다. 파일 내용 전체를 읽기 도구로 열지 않는다.
2. **할 일 정리** — 사용자가 원하는 결과(어떤 기준으로 묶어 무엇을 합/평균/개수 낼지)를 한 줄로 정리한다. 애매하면 가장 그럴듯하게 정하고 그렇게 했다고 말한다.
3. **코드 작성·실행** — `generated/분석.py` 에 저장하고 `mc-python generated/분석.py` 로 실행한다. 출력은 요약 표(수십 줄 이하)만 `print` 한다. 행 전체를 출력하지 않는다.
4. **결과 저장** — 표는 `generated/` 에 엑셀(.xlsx) 또는 CSV, 그래프는 PNG 로 저장한다.
5. **보고** — 핵심 숫자 3~5개와 저장한 파일 경로를 쉬운 말로 알려준다. 계산 방법(어떤 열로 묶었는지, 빠진 값을 어떻게 했는지)도 한 줄 적는다.

실패하면 오류 메시지를 읽고 고쳐서 다시 실행한다. 원본 파일은 고치지 않는다.

## 크기에 따라 도구 고르기
| 파일 크기 | 도구 |
|---|---|
| 약 200MB 이하 | pandas |
| 그보다 크거나, 여러 파일을 합치거나, SQL 이 편할 때 | duckdb (파일을 메모리에 다 올리지 않음) |

## 미리보기 (인코딩 자동 판별)
한국 CSV 는 UTF-8 이 아니라 CP949(EUC-KR)인 경우가 많다. 아래처럼 차례로 시도한다.
```python
import sys, os, pandas as pd
path = r"파일.csv"
print("크기:", round(os.path.getsize(path) / 1024 / 1024, 1), "MB")
for enc in ("utf-8-sig", "cp949", "utf-16"):
    try:
        head = pd.read_csv(path, encoding=enc, nrows=5, sep=None, engine="python")
        break
    except (UnicodeDecodeError, UnicodeError):
        continue
print("인코딩:", enc)
print("열:", list(head.columns))
print(head.to_string())
with open(path, "rb") as f:
    print("행 수(머리글 제외):", sum(1 for _ in f) - 1)
```
엑셀은 `pd.read_excel(path, sheet_name=None, nrows=5)` 로 시트마다 앞부분만 본다.

## pandas 로 집계
```python
import pandas as pd
from pathlib import Path
df = pd.read_csv(r"파일.csv", encoding="cp949")          # 미리보기에서 찾은 인코딩
df["금액"] = pd.to_numeric(df["금액"].astype(str).str.replace(",", ""), errors="coerce")  # "1,200" 같은 글자 숫자
df["일자"] = pd.to_datetime(df["일자"], errors="coerce")

summary = (df.groupby("부서")["금액"]
             .agg(건수="count", 합계="sum", 평균="mean")
             .sort_values("합계", ascending=False)
             .reset_index())
print(summary.head(20).to_string())
print("빈 금액:", df["금액"].isna().sum(), "건")

Path("generated").mkdir(exist_ok=True)
summary.to_excel("generated/부서별_집계.xlsx", index=False)
```
파일이 메모리에 안 들어갈 만큼 크면 `pd.read_csv(..., usecols=[필요한 열], chunksize=200_000)` 로 나눠 읽어 누적하거나, 아래 duckdb 를 쓴다.

## duckdb 로 집계 (큰 파일)
duckdb 는 UTF-8 만 읽는다. CP949 파일이면 먼저 UTF-8 로 바꿔 `generated/` 에 저장한다.
```python
import duckdb
from pathlib import Path
src = r"파일.csv"

# CP949 라면 한 번만 변환 (조금씩 읽어 쓰므로 큰 파일도 괜찮음)
# with open(src, encoding="cp949", errors="replace") as fi, open("generated/utf8.csv", "w", encoding="utf-8") as fo:
#     for line in fi: fo.write(line)
# src = "generated/utf8.csv"

con = duckdb.connect()
print(con.sql(f"DESCRIBE SELECT * FROM read_csv('{src}')"))     # 열 이름과 형식
result = con.sql(f"""
    SELECT 지역, COUNT(*) AS 건수, SUM(매출) AS 합계
    FROM read_csv('{src}')
    WHERE 일자 >= DATE '2026-01-01'
    GROUP BY 지역
    ORDER BY 합계 DESC
""").df()
print(result.head(20).to_string())
Path("generated").mkdir(exist_ok=True)
result.to_excel("generated/지역별_매출.xlsx", index=False)
```
- 여러 파일: `read_csv('폴더/*.csv')`
- 열 이름에 공백·특수문자가 있으면 `"열 이름"` 처럼 큰따옴표로 감싼다.
- 결과를 CSV 로: `con.sql("COPY (SELECT ...) TO 'generated/결과.csv' (HEADER)")`

## 그래프
```python
import matplotlib.pyplot as plt
plt.rcParams["font.family"] = "Malgun Gothic"   # 한글 깨짐 방지 (Windows 기본 글꼴)
plt.rcParams["axes.unicode_minus"] = False
ax = summary.plot.bar(x="부서", y="합계", legend=False, figsize=(8, 4))
ax.set_ylabel("금액(원)")
plt.tight_layout()
plt.savefig("generated/부서별_합계.png", dpi=150)
```

## 자주 하는 실수
- 숫자 열에 쉼표·원·공백이 섞여 있으면 합계가 틀린다 → `to_numeric` 으로 바꾸고, 바꾸지 못한 개수를 알려준다.
- 날짜가 글자로 읽혀 정렬이 틀린다 → `to_datetime`.
- 머리글이 첫 줄이 아니다(제목 줄이 있음) → 미리보기에서 확인하고 `skiprows=` 로 건너뛴다.
- 결과를 사용자에게 보여줄 때 행이 많으면 상위 20개만 보여주고 전체는 파일로 준다.
