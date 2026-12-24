---
name: office-docx
description: 워드(.docx) 문서(보고서, 기안문, 회의록, 안내문 등)를 새로 만들거나 기존 워드 파일 내용을 읽고 고칠 때 사용. 공용 도우미 mc_doc 와 python-docx 로 작업한다.
---

# 워드 문서 만들기 / 읽기

- 스크립트는 스크립트 폴더에 `make_docx.py` 로 저장하고 `mc-python "<스크립트 폴더>\make_docx.py"` 로 실행한다. (스크립트 폴더는 환경 정보의 `Scripts folder for this conversation` 경로로, 사용자에게 안 보인다. 작업 폴더에서 실행하므로 결과는 `generated/…` 로 저장한다. 고칠 때는 같은 스크립트를 고친다)
- 다른 형식으로 바꾸기(한글 .hwpx, PDF, 예전 .doc → .docx)는 코드를 짜지 말고 `mc-python -m mc_convert "원본" .hwpx` (결과 확장자만 바꾼다: .hwpx, .pdf, .docx) 를 실행한다. `[안 됨]` 이 나오면 그 안내를 사용자에게 그대로 전한다.
- 라이브러리는 mc-python 에 들어 있다. `mc-python` 명령이 없다고 나오면 다시 설치하라고 하지 말고 `& "$env:LOCALAPPDATA\Programs\MoruDesk\resources\python\python.exe"` 로 실행한다.

## 만들기
내용만 쓰고 모양(A4, 맑은 고딕, 제목, 표, 쪽 번호)은 `mc_doc` 에 맡긴다. python-docx 로 글꼴·여백·표를 직접 꾸미지 않는다.
```python
import mc_doc
mc_doc.word("업무보고.docx", "2026년 4분기 업무 보고", ["""
작성: 운영팀 / 2026-12-24

# 1. 추진 결과
신규 거래처를 **12곳** 확보했습니다.
- 수도권 8곳
  - 이 가운데 재계약 3곳
- 지방 4곳

# 2. 지점별 매출
""", [["지점", "매출(원)", "비고"], ["서울", 1234567, ""], ["부산", 820000, "신규"], ["합계", 2054567, ""]], """
# 3. 다음 할 일
1. 현황 자료를 모읍니다.
2. 개선 계획을 세웁니다.
"""])
```
- 셋째 값은 글(마크다운)과 표를 순서대로 담은 목록이다. 표는 줄의 목록이나 계산한 데이터프레임(`결과`)을 그대로 넣는다. 글 안의 `| 표 |` 도 된다.
- 글에서 쓰는 것: `# ` `## ` 제목, `- ` 항목, `1. ` `가. ` `① ` 번호(앞에 `- ` 를 붙이지 않는다). 항목과 번호는 두 칸씩 들여쓰면 하위(세 단계까지). `**굵게**`, `![설명](그림.png)`, `[쪽 나눔]`. 열이 많은 표는 `landscape=True` 로 가로 용지에.
- `generated/` 에 저장된다. `[알림]` 이 나오면 그 말대로 내용을 고쳐 다시 실행한다. "점검: 고칠 것 없음" 이면 끝이다.
- 모르는 값은 지어내지 말고 `[확인 필요]` 로 쓰고 답에 알린다. 규정·지침에서 요청에 없는 숫자·날짜·기한을 정했으면 그 자리에도 `[확인 필요]` 를 붙인다.
- 이 틀로 안 되는 모양만 `doc = mc_doc.new_word()` 로 시작해 python-docx 로 더하고, 표는 `mc_doc.add_table(doc, 표)`, 저장한 뒤 `mc_doc.check("generated/문서.docx")` 로 점검한다.

## 읽기
```python
from docx import Document
d = Document("파일.docx")
for b in d.iter_inner_content():            # 글과 표를 문서에 있는 차례대로
    if hasattr(b, "rows"):
        for r in b.rows: print(" | ".join(c.text for c in r.cells))
    elif b.text.strip(): print(b.text)
```
원본은 덮어쓰지 말고 `generated/` 에 새 이름으로 저장한다.
