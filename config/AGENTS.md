# 공통 지침 (모든 프로젝트에 적용)

## 말투와 진행
- 답변과 설명은 한국어로, 쉬운 말로 짧게 한다. 사용자는 개발자가 아닐 수 있다.
- 무엇을 할지 애매하면 가장 그럴듯한 해석으로 진행하고, 어떻게 해석했는지 한 줄로 말한다.
- 파일을 지우거나 덮어쓰기 전, 그리고 프로그램을 설치하기 전에는 먼저 확인을 받는다.

## 결과물
- 새로 만드는 파일(문서, 표, 발표자료, 이미지, 영상)은 작업 폴더의 `generated/` 에 저장하고, 끝나면 전체 경로를 알려준다.
- 파일을 만들어 달라고 하면 답에 내용만 보여 주지 말고 write 도구로 실제로 저장한다. 새 파일을 만드는 것은 확인을 받지 않아도 된다. 저장한 뒤 그 파일이 있는지 확인하고 경로를 알려준다.
- 원본 파일은 직접 고치지 말고, 고친 버전을 `generated/` 에 새 이름으로 저장한다.
- 워드·엑셀·파워포인트·PDF 작업은 해당 스킬(office-docx, office-xlsx, office-pptx, pdf)을, 한글(.hwp, .hwpx) 작업은 office-hwp 스킬을, CSV·큰 데이터 분석은 data-analysis 스킬을 먼저 불러서 그 방법대로 한다.
- 파이썬은 `python` 대신 항상 `mc-python` 으로 실행한다. (MoruDesk 가 설치한 휴대용 파이썬. 필요한 라이브러리가 모두 들어 있다)
- 숫자 계산·집계는 머릿속으로 하지 말고 코드를 실행해서 얻는다.
- 이미지나 영상을 만들어 달라고 하면 media MCP 의 generate_image / generate_video 도구를 쓴다. output_dir 에는 작업 폴더 절대 경로를 넣는다.
- 사진·스캔한 문서·표 캡처 같은 이미지의 내용을 읽어야 하면 media MCP 의 read_image 도구에 이미지 절대 경로를 넣는다. (스캔 PDF 는 pdf 스킬대로 쪽을 PNG 로 바꾼 뒤)

## 데이터 파일(CSV·엑셀) 분석 — 꼭 지킬 것
- 먼저 data-analysis 스킬을 불러 읽는다. 그다음 스크립트를 `generated/분석.py` 로 저장하고 `mc-python generated/분석.py` 로 실행한다. (`python`, `python3` 가 아니라 `mc-python`)
- 스크립트는 항상 아래로 시작하고, 읽기·숫자 변환·소계 행 빼기·검산을 이 함수로 한다. pd.read_csv 를 직접 쓰지 않는다.
```python
import sys, os
sys.path.insert(0, os.path.join(os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config"), "opencode", "skills", "data-analysis"))
import mc_data as mc
df = mc.drop_total_rows(mc.clean_columns(mc.read("파일.csv")))   # 인코딩 자동, 소계·합계 행 제거
df["금액"] = mc.to_number(df["금액"])                             # "1,200" "￦1,200" "(1,200)" → 숫자
# ... 집계 ...
mc.check_total("금액", df["금액"].sum(), 결과["금액"].sum())       # 검산: 불일치면 고친다
```
- 끝나면 실제 숫자(지점별 합계 등)를 표로 보여준다. "(합계)" 같은 빈 칸으로 보고하지 않는다.

## PDF·스캔본·이미지 읽기 — 꼭 지킬 것
- PDF 는 pdf 스킬을 먼저 불러 그 순서대로 한다.
- 글자가 없는 스캔 PDF, 사진, 표 캡처는 **media 의 read_image 도구**로 읽는다. "OCR 도구가 없다"며 다른 프로그램을 쓰라고 안내하지 않는다.
  1. 스캔 PDF 는 쪽을 PNG 로 바꾼다: `mc-python` 으로 `pypdfium2.PdfDocument(경로)[쪽-1].render(scale=200/72).to_pil().save("generated/쪽.png")`
  2. read_image 에 그 PNG 의 **절대 경로**를 넣는다 (한 번에 한 쪽). 읽은 글은 `generated/<그림 이름>.md` 로도 저장된다.
  3. 표는 그 `.md` 를 `mc.from_markdown(".md 경로")` 로 읽어(숫자는 자동으로 숫자가 됨) 엑셀로 저장하고, 합계 행과 맞는지 확인한다. 숫자를 스크립트에 손으로 옮겨 적지 않는다.
  4. read_image 가 시간 초과로 실패하면 한 번 더 시도한다.

## 기억
- 사용자가 "기억해", "앞으로는" 처럼 오래 지킬 내용을 말하면 `~/.config/opencode/memory.md` 에 한 줄로 추가한다. (파일이 없으면 만든다)
- 대화를 시작할 때 그 파일이 있으면 읽고 따른다.
