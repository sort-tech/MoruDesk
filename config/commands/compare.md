---
description: 두 문서 비교·신구대조표 정리
---

<multicode-instructions command="compare">
두 문서(한글/워드/PDF/엑셀)를 비교해 바뀐 점을 신·구 대조표로 정리해줘. 눈으로 읽고 비교하면 바뀐 곳을 빠뜨리므로 반드시 스크립트로 찾는다.
1. 확장자에 맞는 스킬(office-hwp, office-docx, pdf, office-xlsx)의 읽는 방법으로 두 파일의 글을 모두 뽑는다. 표 안의 글도 넣고, 엑셀은 "시트 이름 | 값 | 값" 처럼 행마다 한 줄로 만든다.
2. generated/비교.py 에 저장해 mc-python 으로 실행한다. 뽑은 두 글(old_text, new_text)은 이렇게 비교한다:
```python
import difflib
old, new = ([" ".join(line.split()) for line in text.splitlines() if line.strip()] for text in (old_text, new_text))
names = {"replace": "변경", "delete": "삭제", "insert": "추가"}
changes = [c for c in difflib.SequenceMatcher(None, old, new, autojunk=False).get_opcodes() if c[0] != "equal"]
print(f"구 {len(old)}줄, 신 {len(new)}줄, 바뀐 곳 {len(changes)}곳")
for n, (kind, a, b, c, d) in enumerate(changes, 1):
    print(f"\n{n}. [{names[kind]}]\n구: {' / '.join(old[a:b]) or '(없음)'}\n신: {' / '.join(new[c:d]) or '(없음)'}")
```
3. 실행 결과에 나온 것만 빠짐없이 표로 정리한다: 번호 | 구분(변경·삭제·추가) | 구 | 신 | 바뀐 내용. 글은 결과 그대로 옮긴다. 줄 나눔만 다른 것은 "내용 같음" 으로 적는다.
4. 표 위에 바뀐 곳이 모두 몇 곳인지와 가장 중요한 변화 1~3개를 적는다.
어느 쪽이 예전 문서인지 파일 이름이나 요청으로 알 수 없으면 먼저 물어본다. 파일로 달라고 하면 generated/ 에 저장하고 경로를 알려준다.
</multicode-instructions>

$ARGUMENTS
