"""워드(.docx)와 파워포인트(.pptx)를 만든다. 모델은 내용만 주고, 용지·글꼴·색·표 모양·글자 크기는 여기서 맡는다.

    import mc_doc
    mc_doc.word("보고서.docx", "문서 제목", [글(마크다운) 또는 표, ...])
    mc_doc.ppt("발표자료.pptx", "발표 제목", "부제", [{"제목": ..., "내용": [...]}, ...])

저장하면서 check() 로 넘친 글, 겹친 글, 빈 칸, 남은 견본 글을 찾아 "[알림]" 으로 알려 준다. 모델이 고칠 것만 "[알림]" 이다.
python-docx·python-pptx 를 직접 쓸 때는 new_word(), new_ppt() 로 시작하면 같은 기본 모양(A4, 16:9, 맑은 고딕)이 된다.
"""
from __future__ import annotations

import contextlib
import copy
import io
import re
import unicodedata
from pathlib import Path

FONT = "맑은 고딕"
NAVY, BLUE, PALE, LINE = "1F3864", "2F5597", "E8EDF6", "BFC7D5"
ACCENTS = ("2F5597", "E07B39", "4C9F70", "C9A227", "7A5BA6", "5B9BD5", "A33B3B", "8A8F99", "1F7A8C", "D98BA5", "6B8E23", "8C5A3C")
AMOUNT = r"(?<![\d전당금작내])(?<!(?<![판구])매)"                             # '1월', '전분기', '금년도', '매월' 은 금액이 들어가는 열이다. '구매일' 은 아니다
PLAIN = re.compile(rf"(코드|번호|{AMOUNT}(?:연도|년도|[년월일])|(?<![a-z])(id|no|year|month))$", re.I)      # 숫자라도 쉼표를 넣지 않는 열
DATES = ((0, 999), (1900, 2100), (190001, 210012), (19000101, 21001231))        # 년·월·일 열에 올 수 있는 숫자
TOTAL = re.compile(r"\s*(.*합\s*계|(.*\s)?(총|소|누)?\s*계|(.*\s)?(sub|grand )?total)\s*(\(.*\))?\s*", re.I)     # 합계, 월별 합계, 소계. 회계·통계는 아니다
SAMPLE = re.compile(r"(문서|발표|슬라이드) 제목|핵심 문장 ?\d*|본문 문장\.?|항목 ?\d+|부제목.*|.*lorem ipsum.*|TODO.*"
                    r"|((여기에|이곳에|클릭하여|마우스를 클릭하여)\s*)?(마스터 )?(제목|부제목|내용|텍스트|글)[을를]?\s*(스타일 편집|(입력|추가)(하세요|하십시오)?)\.?", re.I)
ASK = "[확인 필요]"
ASKED = re.compile(r"\[확인\s?필요[^\]]*\]")                            # [확인 필요: 날짜] 처럼 설명을 붙인 것도 센다
JUNK = re.compile(r"[\x00-\x08\x0b-\x1f\ufffe\uffff]")              # 문서에 넣을 수 없는 제어 문자 (PDF 에서 옮긴 글에 섞여 있다)


ORDER = re.compile(rf"{AMOUNT}(분기|회차|차수|주차)$")                       # 차트에서 값이 아니라 이름인 숫자 열
SERIAL = re.compile(r"(순위|순번|번호|코드|(?<![a-z])(id|no))$", re.I)       # 이름으로도 다른 열이 없을 때만 쓰는 숫자 열
_said = []                                                                  # 지금 만드는 문서에서 나온 [알림]


# ---------------------------------------------------------------- 공통

def _notice(text):
    _said.append(text)
    print(f"[알림] {text}")


def _out(name, ext):
    folder, name = re.fullmatch(r"(.*[\\/])?(.*)", str(name), re.S).groups()
    # 윈도우에서 이름에 ':' 가 있으면 오류 없이 빈 파일만 남고 내용이 사라진다. 나머지 글자는 저장이 안 된다.
    fix = lambda v: re.sub(r'[<>:"|?*\x00-\x1f]', "_", re.sub(r"\s*:\s+", " - ", v))
    drive, folder = re.fullmatch(r"([A-Za-z]:(?=[\\/]))?(.*)", folder or "", re.S).groups()
    name = fix(name).strip()
    if name.lower().endswith((".doc", ".ppt")):
        name = name[:-4]
    if not name or re.fullmatch(r"(con|prn|aux|nul|com\d|lpt\d)(\..*)?", name, re.I):      # 윈도우가 장치 이름으로 쓴다
        name = "문서" + name
    p = Path((drive or "") + fix(folder) + name)
    if p.suffix.lower() != ext:
        p = p.with_name(p.name + ext)
    if not p.is_absolute() and p.parts[:1] != ("generated",):
        p = Path("generated") / p
    p.parent.mkdir(parents=True, exist_ok=True)
    return p


def _save(doc, path):
    if path.is_dir():
        raise SystemExit(f"[안 됨] {path} 는 폴더 이름입니다. 다른 파일 이름을 준다.")
    try:
        doc.save(str(path))
    except PermissionError:
        raise SystemExit(f"[안 됨] {path.name} 이 다른 프로그램에 열려 있거나 읽기 전용이라 저장하지 못했습니다. "
                         "사용자에게 그 파일을 닫아 달라고 한 뒤 다시 실행한다.") from None
    print(f"저장: {path.resolve()}")


def _picture(path):
    p = Path(path)
    for q in (p, Path("generated") / p):
        if q.is_file():
            return str(q)
    raise ValueError(f"그림 파일이 없습니다: {path}. 먼저 그림을 만들어 저장하고 그 경로를 준다.")


def _number(v):
    return hasattr(v, "__round__") and not isinstance(v, bool) and getattr(v, "shape", ()) == ()


def _empty(v):
    """None, NaN, NaT, pd.NA, 무한대"""
    try:
        return v is None or bool(v != v) or (_number(v) and abs(v) == float("inf"))
    except (TypeError, ValueError):               # pd.NA 는 참·거짓을 물으면 오류가 난다
        return type(v).__name__ == "NAType"


def _clean(text):
    """제목처럼 모양 없이 넣는 글."""
    return "" if text is None else JUNK.sub("", str(text)).replace("**", "").strip()


def _text(v, plain=False):
    """칸에 넣을 글. 숫자는 천 단위 쉼표."""
    if _empty(v):
        return ""
    if hasattr(v, "strftime"):
        if hasattr(v, "freqstr"):                 # 2026-01 같은 기간(Period)
            return str(v)
        clock = hasattr(v, "hour") and (v.hour or v.minute or v.second)
        if not hasattr(v, "year"):
            return v.strftime("%H:%M")
        return v.strftime("%Y-%m-%d %H:%M" if clock else "%Y-%m-%d")
    if _number(v):
        if v == round(v):
            return str(int(v)) if plain else f"{int(v):,}"
        if plain:
            return str(v)
        return f"{v:,.{8 if abs(v) < 0.001 else 4 if abs(v) < 10 else 2}f}".rstrip("0").rstrip(".")
    return re.sub(r"<br\s*/?>", "\n", JUNK.sub("", str(v)), flags=re.I).strip()


def _plain(head, cells):
    """쉼표를 넣지 않는 열인가: 코드·번호·날짜. '월' 로 끝나도 값이 금액이면 아니다."""
    m = PLAIN.search(head)
    if not m or m[1].lower() in ("코드", "번호", "id", "no"):
        return bool(m)
    values = [v for v in cells if _number(v) and not _empty(v)]
    return all(any(a <= v <= b for a, b in DATES) for v in values) and not any("," in v for v in cells if isinstance(v, str))


def _order(head, cells):
    """차트에서 이름으로 쓰는 숫자 열인가: 1~4 분기, 20261 같은 순서. 값이 크면 분기 금액이다."""
    values = [v for v in cells if _number(v) and not _empty(v)]
    return bool(ORDER.search(head)) and all(v == round(v) and (0 <= v <= 999 or 19000 <= v <= 21009 or 190001 <= v <= 210099) for v in values)


def _total(row):
    """합계 줄인가. 앞에 순위·부서 열이 있으면 둘째 칸에 '합계' 가 온다."""
    return any(TOTAL.fullmatch(v) for v in row[:2])


def _frame(df):
    """groupby·pivot 결과에서 줄 이름(인덱스)을 열로 되살린다. 그대로 두면 '지점' 같은 이름 열이 말없이 사라진다."""
    if not hasattr(df, "columns"):
        df = df.to_frame(df.name if df.name is not None else "값")
    many = df.index.nlevels > 1
    if many or df.index.name is not None or df.index.dtype.kind not in "iufb":
        used, names = {str(c) for c in df.columns}, []
        for k, n in enumerate(df.index.names, 1):         # 이름이 없거나 열과 겹치면 새로 짓는다
            n = "구분" if n is None else str(n)
            while n in used:
                n += f" {k}"
            used.add(n)
            names.append(n)
        old = df.index.name
        if many or old not in list(df.columns) or [str(v) for v in df.index] != [str(v) for v in df[old]]:
            df = df.set_axis(df.index.set_names(names if many else names[0]), axis=0).reset_index()
    if getattr(df.columns, "nlevels", 1) > 1:
        df = df.set_axis([" ".join(str(x) for x in c if str(x)) for c in df.columns], axis=1)
    return df


def _table(data):
    """표를 글자 칸으로. 데이터프레임(묶어서 계산한 것도), 줄의 목록(첫 줄이 머리글), 사전의 목록을 받는다."""
    if hasattr(data, "columns") or hasattr(data, "to_frame"):
        data = _frame(data)
        rows = [list(data.columns)] + [list(r) for r in data.itertuples(index=False)]
    else:
        rows = list(data)
        if rows and isinstance(rows[0], dict):
            keys = list(rows[0])
            rows = [keys] + [[r.get(k) for k in keys] for r in rows]
        if any(not isinstance(r, (list, tuple)) for r in rows):   # 글자 하나씩 칸이 되는 것을 막는다
            raise ValueError('표는 줄의 목록입니다. 예: [["구분", "금액"], ["매출", 1200]]. 워드에서는 글과 표를 [글, 표, 글] 처럼 한 목록에 담는다.')
        rows = [list(r) for r in rows]
    if len(rows) == 1 and hasattr(data, "columns"):
        raise ValueError(f"표의 내용이 0줄입니다 (열: {', '.join(map(str, rows[0]))}). 거르는 조건을 확인한다.")
    if len(rows) < 2:
        raise ValueError('표에는 머리글 줄과 내용 줄이 있어야 합니다. 예: [["구분", "금액"], ["매출", 1200]]')
    width = max(map(len, rows))
    short = [i for i, r in enumerate(rows) if len(r) != width]
    if short:
        _notice(f"표의 칸 수가 줄마다 다릅니다 ({short[0] + 1}번째 줄: {len(rows[short[0]])}칸, 가장 긴 줄: {width}칸). 칸을 맞춘다.")
    rows = [r + [None] * (width - len(r)) for r in rows]
    head = [_text(v, True) for v in rows[0]]
    plain = [_plain(h, [r[c] for r in rows[1:]]) for c, h in enumerate(head)]
    return [head] + [[_text(v, plain[c]) for c, v in enumerate(r)] for r in rows[1:]]


def _sides(rows):
    """열마다 정렬: 숫자는 오른쪽(right), 코드·날짜 숫자는 가운데(center), 글은 왼쪽(left)."""
    out = []
    for c, head in enumerate(rows[0]):
        cells = [r[c] for r in rows[1:] if r[c] not in ("", "-") and not ASKED.fullmatch(r[c])]
        number = bool(cells) and all(re.fullmatch(r"[-+△▲(]?\s*[₩$]?[\d,]+(\.\d+)?[\s%p)원명건개억만천시간분회대배점]*", v) for v in cells)
        out.append("left" if not number else "center" if _plain(head, cells) else "right")
    return out


def _bold(text):
    """'**굵게**' 를 (글, 굵게) 조각으로."""
    text = re.sub(r"`([^`]+)`", r"\1", JUNK.sub("", str(text)))
    text = re.sub(r"\[([^\]]+)\]\((https?://[^)\s]+)\)", r"\1 (\2)", text)
    parts = re.split(r"\*\*(.+?)\*\*", text)
    return [(t, i % 2 == 1) for i, t in enumerate(parts) if t]


# ---------------------------------------------------------------- 글이 차지하는 크기 어림

def _width(text, size, bold=False):
    """글의 폭(pt). 윈도우의 맑은 고딕을 재서 맞춘 값이다. 작게 잡으면 넘친 글을 놓친다."""
    n = 0.0
    for ch in text:
        kind = unicodedata.east_asian_width(ch)
        n += 1.0 if kind in "WF" else (1.06 if bold else 1) * (       # 한글은 굵어도 폭이 같다
            0.35 if ch == " " else 0.3 if ch in ".,:;·'|!" else
            0.85 if kind == "A" or ch in "%~+@&mMwW" else 0.62 if ch.isupper() else 0.56)
    return n * size


def _lines(text, size, width, bold=False):
    """단어 단위로 줄을 바꿀 때의 줄 수."""
    total = 0
    for part in str(text).split("\n") or [""]:
        used, lines = 0.0, 1
        for word in part.split(" "):
            w = _width(word, size, bold)
            gap = _width(" ", size) if used else 0
            if used and used + gap + w > width:
                lines, used, gap = lines + 1, 0.0, 0
            if w > width:                         # 한 줄보다 긴 단어는 글자에서 잘린다
                lines += int(w // width)
                w %= width
            used += gap + w
        total += lines
    return total


def _shares(rows, size, total, pad):
    """열 너비와, 낱말이 중간에 꺾이지 않는지. 열마다 가장 긴 낱말은 들어가게 하고 남는 폭을 내용 길이대로 나눈다."""
    least, want = [], []
    for c in range(len(rows[0])):
        word = line = 0.0
        for i, r in enumerate(rows):
            strong, text = i == 0 or _total(r) or "**" in r[c], r[c].replace("**", "")
            # 긴 주소처럼 한없이 긴 낱말은 끊어도 된다. 다 넣으려 하면 다른 열이 꺾인다.
            word = max([word] + [min(_width(w, size, strong), total * 0.35) for w in text.split()])
            line = max([line] + [_width(v, size, strong) for v in text.split("\n")])
        least.append(max(word + pad + 1, 30))
        want.append(max(min(line + pad + 1, total * 0.6), least[-1]))
    if sum(want) <= total or sum(least) >= total:
        base = want if sum(want) <= total else least
        return [w * total / sum(base) for w in base], sum(least) <= total
    spare, more = total - sum(least), sum(want) - sum(least)
    return [a + (b - a) * spare / more for a, b in zip(least, want)], True


# ---------------------------------------------------------------- 워드

def _word_font(rpr):
    """한글·영문 글꼴을 모두 FONT 로. python-docx 의 font.name 은 영문 글꼴만 바꾼다."""
    from docx.oxml.ns import qn
    f = rpr.get_or_add_rFonts()
    for key in list(f.attrib):
        del f.attrib[key]
    for slot in ("ascii", "hAnsi", "eastAsia", "cs"):
        f.set(qn(f"w:{slot}"), FONT)


def new_word(landscape=False):
    """기본 모양이 정해진 빈 워드 문서: A4, 맑은 고딕 11pt, 제목 모양, 아래 가운데 쪽 번호."""
    from docx import Document
    from docx.enum.section import WD_ORIENT
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Mm, Pt, RGBColor

    _said.clear()
    doc = Document()
    s = doc.sections[0]
    s.page_width, s.page_height = (Mm(297), Mm(210)) if landscape else (Mm(210), Mm(297))
    s.orientation = WD_ORIENT.LANDSCAPE if landscape else WD_ORIENT.PORTRAIT
    s.left_margin = s.right_margin = s.top_margin = Mm(25)
    s.bottom_margin = Mm(20)
    s.header_distance = s.footer_distance = Mm(10)

    root = doc.styles.element
    base = root.find(qn("w:docDefaults")).find(qn("w:rPrDefault")).find(qn("w:rPr"))
    for rpr in [base] + [e.getparent() for e in root.iter(qn("w:rFonts")) if e.getparent() is not base]:
        _word_font(rpr)
    lang = base.find(qn("w:lang"))
    if lang is not None:
        lang.set(qn("w:eastAsia"), "ko-KR")

    _word_font(doc.styles["Normal"].element.get_or_add_rPr())
    looks = {"Normal": (11, None, 0, 6), "Title": (20, NAVY, 0, 18), "Heading 1": (15, NAVY, 18, 6),
             "Heading 2": (13, BLUE, 12, 4), "Heading 3": (11.5, "404040", 8, 3)}
    for name, (size, color, before, after) in looks.items():
        st = doc.styles[name]
        st.font.size = Pt(size)
        st.paragraph_format.space_before, st.paragraph_format.space_after = Pt(before), Pt(after)
        if color:
            st.font.bold, st.font.color.rgb = True, RGBColor.from_string(color)
            st.paragraph_format.keep_with_next = True
    doc.styles["Normal"].paragraph_format.line_spacing = 1.3
    title = doc.styles["Title"]
    title.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.CENTER
    line = title.element.pPr.find(qn("w:pBdr"))
    if line is not None:
        title.element.pPr.remove(line)

    foot = s.footer.paragraphs[0]
    foot.alignment = WD_ALIGN_PARAGRAPH.CENTER
    page = OxmlElement("w:fldSimple")
    page.set(qn("w:instr"), "PAGE")
    page.append(OxmlElement("w:r"))
    page[0].append(OxmlElement("w:t"))
    page[0][0].text = "1"
    foot._p.append(page)

    doc.core_properties.author = doc.core_properties.comments = ""
    return doc


def _word_runs(p, text):
    for part, strong in _bold(text):
        p.add_run(part).bold = strong or None


def add_table(doc, data):
    """워드 문서에 표를 넣는다: 머리글 음영과 쪽마다 반복, 내용에 맞춘 열 너비, 숫자는 오른쪽, 합계 줄은 굵게."""
    from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Pt

    rows = _table(data)
    s = doc.sections[-1]
    room = (s.page_width - s.left_margin - s.right_margin) / 12700
    for size in (10, 9, 8):                               # 좁으면 글자를 줄여 낱말이 꺾이지 않게 한다
        widths, whole_words = _shares(rows, size, room, 11)
        if whole_words:
            break
    if not whole_words or (size == 8 and s.page_width < s.page_height):
        _notice(f"표의 열이 {len(rows[0])}개라 칸이 좁습니다. " + (
            "mc_doc.word(..., landscape=True) 로 가로 용지에 만든다." if s.page_width < s.page_height else "꼭 필요한 열만 남기거나 표를 나눈다."))
    t = doc.add_table(rows=len(rows), cols=len(rows[0]))
    t.style, t.alignment, t.autofit = "Table Grid", WD_TABLE_ALIGNMENT.CENTER, False
    edges = OxmlElement("w:tblBorders")
    for side in ("top", "left", "bottom", "right", "insideH", "insideV"):
        e = OxmlElement(f"w:{side}")
        for k, v in (("val", "single"), ("sz", "4"), ("space", "0"), ("color", LINE)):
            e.set(qn(f"w:{k}"), v)
        edges.append(e)
    pr = t._tbl.tblPr
    pr.insert_element_before(edges, "w:shd", "w:tblLayout", "w:tblCellMar", "w:tblLook")
    whole = pr.find(qn("w:tblW"))
    whole.set(qn("w:type"), "dxa")
    whole.set(qn("w:w"), str(round(sum(widths) * 20)))
    sides = [getattr(WD_ALIGN_PARAGRAPH, v.upper()) for v in _sides(rows)]
    for c, w in enumerate(widths):
        t.columns[c].width = Pt(w)
    for r, row in enumerate(t.rows):
        trpr = row._tr.get_or_add_trPr()
        trpr.append(OxmlElement("w:cantSplit"))
        if r == 0:
            trpr.append(OxmlElement("w:tblHeader"))
        strong = r == 0 or _total(rows[r])
        for c, cell in enumerate(row.cells):
            cell.width, cell.vertical_alignment = Pt(widths[c]), WD_CELL_VERTICAL_ALIGNMENT.CENTER
            p = cell.paragraphs[0]
            p.paragraph_format.space_before = p.paragraph_format.space_after = Pt(2)
            p.paragraph_format.line_spacing = 1.1
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER if r == 0 else sides[c]
            _word_runs(p, rows[r][c])
            for run in p.runs:
                run.font.size = Pt(size)
                run.bold = strong or run.bold
            if strong:
                shade = OxmlElement("w:shd")
                for k, v in (("val", "clear"), ("color", "auto"), ("fill", PALE)):
                    shade.set(qn(f"w:{k}"), v)
                cell._tc.get_or_add_tcPr().insert_element_before(shade, "w:noWrap", "w:tcMar", "w:textDirection", "w:tcFitText", "w:vAlign")
    doc.add_paragraph().paragraph_format.space_after = Pt(4)      # 표와 다음 글 사이
    return t


def _word_text(doc, text):
    """마크다운: # 제목, - 항목(들여쓰면 하위), 1. 번호, | 표 |, ![설명](그림), **굵게**, [쪽 나눔]."""
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.shared import Mm, Pt

    lines = str(text).replace("\r", "").split("\n")
    i, steps, inline = 0, [], False                       # steps: 지금 목록에서 단계마다의 들여쓰기. inline: '제3조 ① …' 처럼 줄 가운데서 시작한 ①
    while i < len(lines):
        raw = lines[i]
        line = raw.strip().removeprefix("> ")
        i += 1
        if not line or re.fullmatch(r"[-*_]{3,}|```\w*", line):
            continue
        line = re.sub(r"^[-*•]\s+(?=([가나다라마바사아자차카타파하][.)]|\d{1,2}[.)]|[①-⑳])\s)", "", line)      # '- 가. ' 는 '가. '
        inline = "①" in line[1:] or (inline and line[0] in "②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳")
        listed = re.match(r"[-*•]\s+(.*)", line) or re.match(r"(\d{1,2}[.)]|[가나다라마바사아자차카타파하][.)]|[①-⑳])\s+(.*)", line)
        if inline and line[0] in "②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳":
            listed = None
        indent = len(raw.expandtabs(4)) - len(raw.expandtabs(4).lstrip())
        steps = [n for n in steps if n < indent] + [indent] if listed else []
        deep = min(len(steps) - 1, 2)
        if line.startswith("|"):
            block = [line]
            while i < len(lines) and lines[i].strip().startswith("|"):
                block.append(lines[i].strip())
                i += 1
            rows = [[c.strip().replace("\\|", "|") for c in re.split(r"(?<!\\)\|", b.strip("|"))] for b in block]
            add_table(doc, [r for r in rows if not all(re.fullmatch(r":?-+:?", c) for c in r)])
            continue
        if m := re.match(r"(#{1,6})\s+(.*)", line):
            doc.add_heading(_clean(m[2]), min(len(m[1]), 3))
        elif m := re.fullmatch(r"!\[(.*?)\]\((.+?)\)", line):
            s = doc.sections[-1]
            p = doc.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            pic = p.add_run().add_picture(_picture(m[2]))
            room = min(s.page_width - s.left_margin - s.right_margin, Mm(150))
            if pic.width > room:
                pic.width, pic.height = int(room), int(pic.height * room / pic.width)
            if m[1]:
                p.paragraph_format.keep_with_next = True
                note = doc.add_paragraph()
                note.alignment = WD_ALIGN_PARAGRAPH.CENTER
                note.add_run(_clean(m[1])).font.size = Pt(9.5)
        elif line == "[쪽 나눔]":
            doc.add_page_break()
        elif listed and listed.re.groups == 1:
            p = doc.add_paragraph(style="List Bullet" + ("", " 2", " 3")[deep])
            p.paragraph_format.space_after = Pt(3)
            _word_runs(p, listed[1])
        elif listed:
            # 번호는 쓴 그대로 둔다. 워드의 자동 번호는 앞 목록의 번호를 이어받아 틀어진다.
            p = doc.add_paragraph()
            f = p.paragraph_format
            f.left_indent, f.first_line_indent, f.space_after = Mm(7 + 6 * deep), Mm(-6), Pt(3)
            f.tab_stops.add_tab_stop(f.left_indent)
            _word_runs(p, f"{listed[1]}\t{listed[2]}")
        else:
            _word_runs(doc.add_paragraph(), line)


def word(name, title, body, landscape=False):
    """워드 문서를 generated/ 에 만든다. body 는 글(마크다운) 하나, 또는 글과 표(목록·데이터프레임)를 순서대로 담은 목록."""
    path = _out(name, ".docx")
    doc = new_word(landscape)
    if title:
        doc.add_heading(_clean(title), 0)
        doc.core_properties.title = _clean(title)[:255]
    if isinstance(body, str) or hasattr(body, "to_frame") or not hasattr(body, "__iter__") or hasattr(body, "columns"):
        body = [body]
    for part in body:
        if part is None:
            continue
        if isinstance(part, str) or _number(part):
            _word_text(doc, part)
        else:
            add_table(doc, part)
    _save(doc, path)
    check(path)
    return path


# ---------------------------------------------------------------- 파워포인트

SLIDE = (13.333, 7.5)
LEFT, TOP, WIDE, HIGH = 0.6, 1.55, 12.13, 5.25        # 본문 자리(인치)
KEYS = {"제목": "title", "내용": "body", "표": "table", "차트": "chart", "그림": "picture", "왼쪽": "left", "오른쪽": "right",
        "구역": "section", "노트": "notes", "bullets": "body", "content": "body", "image": "picture"}
KNOWN = "제목, 내용, 표, 차트, 그림, 왼쪽, 오른쪽, 구역, 노트"


def new_ppt():
    """기본 모양이 정해진 빈 발표자료: 16:9, 맑은 고딕, 왼쪽 정렬 제목. 레이아웃 0 표지, 1 제목+내용, 2 구역, 3 두 단, 5 제목만."""
    from lxml import etree
    from pptx import Presentation
    from pptx.oxml import parse_xml
    from pptx.oxml.ns import nsdecls, qn
    from pptx.util import Inches

    _said.clear()
    prs = Presentation()
    scale = Inches(SLIDE[0]) / prs.slide_width
    prs.slide_width, prs.slide_height = Inches(SLIDE[0]), Inches(SLIDE[1])
    master = prs.slide_master
    for holder in [master, *prs.slide_layouts]:       # 4:3 자리를 16:9 폭으로 늘린다
        for xfrm in holder._element.iter(qn("a:xfrm")):
            off, ext = xfrm.find(qn("a:off")), xfrm.find(qn("a:ext"))
            if off is not None and ext is not None:
                off.set("x", str(int(int(off.get("x")) * scale)))
                ext.set("cx", str(int(int(ext.get("cx")) * scale)))

    def place(shape, x, y, w, h, anchor=None):
        shape.left, shape.top, shape.width, shape.height = (Inches(v) for v in (x, y, w, h))
        if anchor:
            shape._element.txBody.find(qn("a:bodyPr")).set("anchor", anchor)

    # 테마: 글꼴과 색. 사용자가 파워포인트의 '디자인'에서 한 번에 바꿀 수 있다.
    part = next(r.target_part for r in master.part.rels.values() if r.reltype.endswith("/theme"))
    theme = etree.fromstring(part.blob)
    for kind in ("a:majorFont", "a:minorFont"):
        font = next(theme.iter(qn(kind)))
        font.find(qn("a:latin")).set("typeface", FONT)
        font.find(qn("a:ea")).set("typeface", FONT)
    colors = next(theme.iter(qn("a:clrScheme")))
    for key, value in {"dk2": NAVY, "lt2": PALE, **{f"accent{i}": c for i, c in enumerate(ACCENTS[:6], 1)}}.items():
        slot = colors.find(qn(f"a:{key}"))
        slot[:] = [etree.SubElement(slot, qn("a:srgbClr"), val=value)]
    part._blob = etree.tostring(theme, xml_declaration=True, encoding="UTF-8", standalone=True)

    holders = {s.placeholder_format.idx: s for s in master.placeholders}
    place(holders[0], LEFT, 0.45, WIDE, 0.95, "ctr")
    place(holders[1], LEFT, TOP, WIDE, HIGH)
    styles = master._element.find(qn("p:txStyles"))
    head = styles.find(qn("p:titleStyle")).find(qn("a:lvl1pPr"))
    head.set("algn", "l")
    run = head.find(qn("a:defRPr"))
    run.set("sz", "2800")
    run.set("b", "1")
    next(run.iter(qn("a:schemeClr"))).set("val", "tx2")
    for level, size in enumerate((20, 18, 16, 16, 16), 1):
        ppr = styles.find(qn("p:bodyStyle")).find(qn(f"a:lvl{level}pPr"))
        ppr.find(qn("a:defRPr")).set("sz", str(size * 100))
        old = ppr.find(qn("a:spcBef"))
        old.addprevious(parse_xml(f'<a:lnSpc {nsdecls("a")}><a:spcPct val="110000"/></a:lnSpc>'))
        old[:] = [parse_xml(f'<a:spcPts {nsdecls("a")} val="{1000 if level == 1 else 500}"/>')]

    # 표지와 구역 쪽: 남색 바탕에 흰 글
    for index, spots in ((0, {0: (0.9, 2.3, 11.5, 1.5, "b", 36), 1: (0.9, 4.0, 11.5, 1.2, "t", 20)}),
                         (2, {0: (0.9, 2.9, 11.5, 1.5, "ctr", 32), 1: (0.9, 4.5, 11.5, 0.9, "t", 18)})):
        layout = prs.slide_layouts[index]
        layout._element.cSld.insert(0, parse_xml(
            f'<p:bg {nsdecls("p", "a")}><p:bgPr><a:solidFill><a:schemeClr val="tx2"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>'))
        for s in layout.placeholders:
            spot = spots.get(s.placeholder_format.idx)
            if spot is None:
                continue
            place(s, *spot[:5])
            body = s._element.txBody
            old = body.find(qn("a:lstStyle"))
            new = parse_xml(f'<a:lstStyle {nsdecls("a")}><a:lvl1pPr marL="0" indent="0" algn="l"><a:buNone/>'
                            f'<a:defRPr sz="{spot[5] * 100}" b="{int(s.placeholder_format.idx == 0)}" cap="none"><a:solidFill>'
                            f'<a:schemeClr val="bg1"/></a:solidFill></a:defRPr></a:lvl1pPr></a:lstStyle>')
            body.replace(old, new) if old is not None else body.insert(1, new)
    half = (WIDE - 0.5) / 2
    for s in prs.slide_layouts[3].placeholders:
        if s.placeholder_format.idx in (1, 2):
            place(s, LEFT + (half + 0.5) * (s.placeholder_format.idx - 1), TOP, half, HIGH)
            old = s._element.txBody.find(qn("a:lstStyle"))
            if old is not None:
                old[:] = []                               # 글자 크기는 마스터를 따른다
    prs.core_properties.author = prs.core_properties.last_modified_by = prs.core_properties.title = ""
    return prs


def _items(value):
    """내용을 [(단계, 글)] 로. 글 하나, 줄의 목록, 목록 속의 목록(하위 항목)을 받는다."""
    if value is None:
        return []
    if isinstance(value, str) or not hasattr(value, "__iter__"):
        value = str(value).split("\n")
    out = []
    for v in value:
        if v is None:
            continue
        if isinstance(v, (list, tuple)):
            out += [(1, t) for _, t in _items(v)]
            continue
        for line in str(v).split("\n"):
            text = re.sub(r"^\s*[-*•·]\s+", "", line).strip()
            if text:
                out.append((1 if len(line) - len(line.lstrip(" \t")) >= 2 else 0, text))
    return out


def _height(items, size, width):
    """항목들이 차지하는 높이(pt). 줄 간격 110%, 맑은 고딕의 줄 높이 1.33."""
    total = 0.0
    for level, text in items:
        s = size - 2 * level
        total += _lines(text.replace("**", ""), s, width - 27 - 30 * level) * s * 1.33 * 1.1 + (5 if level else 10)
    return total


def _fit(items, width, height):
    """들어가는 가장 큰 글자 크기(20~16). 16 에도 안 들어가면 None."""
    return next((s for s in (20, 18, 16) if _height(items, s, width) <= height), None)


def _split(items, width, height):
    """16pt 로도 넘치는 항목들을 여러 장으로 나눈다. 하위 항목은 위 항목과, 굵은 첫 줄(소제목)은 모든 장과 함께 둔다."""
    if len(items) > 1 and re.fullmatch(r"\*\*[^*]+\*\*", items[0][1]) and len(items[0][1]) < 34:
        head = items[:1]
        return [head + page for page in _split(items[1:], width, height - _height(head, 18, width))]
    groups = []
    for item in items:
        if item[0] and groups:
            groups[-1].append(item)
        else:
            groups.append([item])
    pages = [[]]
    for g in groups:
        if pages[-1] and _height(pages[-1] + g, 18, width) > height:
            pages.append([])
        pages[-1] += g
    return pages


def _ppt_runs(p, text, size=None, bold=False):
    from pptx.util import Pt
    for part, strong in _bold(text):
        for i, line in enumerate(part.split("\n")):
            if i:
                p.add_line_break()
            r = p.add_run()
            r.text = line
            if strong or bold:
                r.font.bold = True
            if size:                                      # 문단(p.font)이 아니라 글 조각에 준다
                r.font.size = Pt(size)


def _fill(frame, items, size=20):
    for i, (level, text) in enumerate(items):
        p = frame.paragraphs[0] if i == 0 else frame.add_paragraph()
        p.level = level
        _ppt_runs(p, text, None if size == 20 else size - 2 * level)


def _slide(prs, layout, title, drop=()):
    from pptx.util import Pt
    slide = prs.slides.add_slide(prs.slide_layouts[layout])
    shape = slide.shapes.title
    title = _clean(title)
    shape.text_frame.text = title
    if layout not in (0, 2):
        width = WIDE * 72 - 15
        size = next((s for s in (28, 24, 22) if _lines(title, s, width, True) == 1), 22)
        if size != 28:
            for r in shape.text_frame.paragraphs[0].runs:
                r.font.size = Pt(size)
    for s in list(slide.placeholders):
        if s.placeholder_format.idx in drop:
            s._element.getparent().remove(s._element)
    if layout != 0:                                       # 쪽 번호: python-pptx 는 레이아웃의 쪽 번호 칸을 옮겨 오지 않는다
        for s in prs.slide_layouts[layout].placeholders:
            if s.placeholder_format.idx == 12:
                mark = copy.deepcopy(s._element)
                next(mark.iter("{http://schemas.openxmlformats.org/drawingml/2006/main}t")).text = str(len(prs.slides))
                slide.shapes._spTree.append(mark)
    return slide


def _ppt_table(slide, rows, top, size, heights, widths, sides):
    from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
    from pptx.util import Inches, Pt
    shape = slide.shapes.add_table(len(rows), len(rows[0]), Inches(LEFT), Inches(top), Inches(WIDE), Pt(sum(heights)))
    t = shape.table
    for c, w in enumerate(widths):
        t.columns[c].width = Pt(w)
    for r, row in enumerate(rows):
        t.rows[r].height = Pt(heights[r])
        strong = r == 0 or _total(row)
        for c, text in enumerate(row):
            cell = t.cell(r, c)
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            p = cell.text_frame.paragraphs[0]
            p.alignment = PP_ALIGN.CENTER if r == 0 else getattr(PP_ALIGN, sides[c].upper())
            _ppt_runs(p, text, size, strong)


def _row_heights(rows, size, widths):
    return [max(_lines(v.replace("**", ""), size, w - 15, r == 0 or _total(row) or "**" in v) for v, w in zip(row, widths)) * size * 1.33 + 12
            for r, row in enumerate(rows)]


def _chart_data(spec):
    """차트 → (종류, 이름들, {계열: 숫자들}). 데이터프레임, 또는 {"종류": "막대", "이름": [...], "값": {"매출": [...]}}."""
    kind = "막대"
    if isinstance(spec, dict):
        kind = spec.get("종류", spec.get("kind", kind))
        spec = spec.get("표", spec)
    if isinstance(spec, (list, tuple)) and spec:          # 표처럼 줄의 목록으로 준 것
        import pandas as pd
        if isinstance(spec[0], dict):
            spec = pd.DataFrame(list(spec))
        else:
            head = list(spec[0]) if isinstance(spec[0], (list, tuple)) else []
            years = len(head) > 2 and all(_number(v) and 1900 <= v <= 2100 for v in head[1:])
            if len(head) < 2 or (not years and any(_number(v) for v in head[1:])) or any(len(r) != len(head) for r in spec[1:]):
                raise ValueError('차트를 줄의 목록으로 줄 때는 첫 줄이 머리글이고 칸 수가 모두 같아야 합니다. 예: [["지점", "매출"], ["서울", 120], ["부산", 80]]')
            spec = pd.DataFrame(list(spec[1:]), columns=[str(v) for v in head])
    if hasattr(spec, "columns") or hasattr(spec, "to_frame"):
        import mc_data as mc
        import pandas as pd
        spec = _frame(spec)
        if not spec.columns.is_unique:
            raise ValueError(f"차트에 넣은 표에 이름이 같은 열이 있습니다: {', '.join(map(str, spec.columns[spec.columns.duplicated()]))}. 열 이름을 다르게 바꾼다.")
        with contextlib.redirect_stdout(io.StringIO()):   # 합계 줄은 늘 빼므로 알림이 필요 없다
            df = mc.drop_total_rows(spec)
        numeric = [c for c in df.columns if pd.api.types.is_numeric_dtype(df[c]) and df[c].dtype != bool]
        nums = [c for c in numeric if not (_plain(str(c), df[c].tolist()) or _order(str(c), df[c].tolist()) or SERIAL.search(str(c)))]
        if not nums:
            raise ValueError(f"차트로 그릴 숫자 열이 없습니다 (열: {', '.join(map(str, df.columns))}). 값은 따옴표·쉼표·단위 없이 숫자로 준다.")
        others = [c for c in df.columns if c not in nums]
        labels = [c for c in others if c not in numeric or not SERIAL.search(str(c))] or others      # 순위·번호보다 지점 이름이 먼저다
        if not labels and len(nums) > 1:
            labels, nums = nums[:1], nums[1:]
        names, values = [_text(v, True) for v in df[labels[0]]] if labels else [], {str(c): df[c].tolist() for c in nums}
        used = labels[:1]
        for more in (labels, others):                     # 지역·지점처럼 이름 열이 둘이면 '수도권 강남' 으로 잇는다
            if len(set(names)) < len(names):
                used = more
                names = [" ".join(_text(v, True) for v in row) for row in zip(*(df[c] for c in more))]
        left = [str(c) for c in others if c in numeric and c not in used and not SERIAL.search(str(c))]
        if left:
            _notice(f"차트에서 뺌: {', '.join(left)} (날짜나 순서로 보이는 숫자 열). 값이면 열 이름을 바꾸거나 \"값\" 에 직접 넣는다.")
    elif not isinstance(spec, dict):
        raise ValueError('차트는 {"종류": "막대", "이름": ["서울", "부산"], "값": {"매출": [120, 80]}} 모양이거나 데이터프레임입니다.')
    else:
        names, values = list(spec.get("이름", spec.get("labels", []))), spec.get("값", spec.get("values", {}))
        if not isinstance(values, dict):
            values = {"값": list(values)}
    kinds = {"막대": "bar", "세로막대": "bar", "column": "bar", "꺾은선": "line", "선": "line", "원": "pie", "원형": "pie", "파이": "pie"}
    short = re.sub(r"\s|그래프|차트|chart", "", str(kind).lower())
    kind = kinds.get(short, short)
    if kind not in ("bar", "line", "pie"):
        raise ValueError(f'차트 종류는 "막대", "꺾은선", "원" 중 하나입니다 (받은 것: {kind}).')
    if not names or not values:
        raise ValueError('차트에는 이름과 값이 있어야 합니다. 예: {"종류": "막대", "이름": ["서울", "부산"], "값": {"매출": [120, 80]}}')
    for key, row in values.items():
        if len(row) != len(names):
            raise ValueError(f"차트의 이름은 {len(names)}개인데 '{key}' 값은 {len(row)}개입니다. 개수를 맞춘다.")
        bad = next((v for v in row if not _empty(v) and not _number(v)), None)
        if bad is not None:
            raise ValueError(f"차트의 '{key}' 값에 숫자가 아닌 것이 있습니다: {bad!r}. 따옴표·쉼표·단위 없이 숫자로 준다.")
    values = {_clean(k): [None if _empty(v) else float(v) for v in row] for k, row in values.items()}
    if kind == "pie" and (len(values) > 1 or any(v is not None and v < 0 for row in values.values() for v in row)):
        raise ValueError(f"원 차트에는 음수가 없는 값 한 가지만 넣습니다 (받은 것: {', '.join(values)}). 슬라이드를 나누거나 막대 차트로 바꾼다.")
    tops = {k: max((abs(v) for v in row if v is not None), default=0) for k, row in values.items()}
    small = [k for k, top in tops.items() if 0 < top * 50 < max(tops.values())]
    if small:                                                 # 매출과 달성률처럼 크기가 다르면 작은 쪽은 바닥에 붙어 보이지 않는다
        _notice(f"차트에서 뺌: {', '.join(small)} (다른 값보다 너무 작아 보이지 않는다). 필요하면 다른 슬라이드에 차트나 표로 넣는다.")
        values = {k: row for k, row in values.items() if k not in small}
    return kind, [_text(n, True) for n in names], values


def _ppt_chart(slide, spec, x, y, w, h):
    from pptx.chart.data import CategoryChartData
    from pptx.dml.color import RGBColor
    from pptx.enum.chart import XL_CHART_TYPE, XL_LABEL_POSITION, XL_LEGEND_POSITION
    from pptx.util import Inches, Pt

    kind, names, values = _chart_data(spec)
    data = CategoryChartData(number_format="#,##0.##" if any(v and v % 1 for row in values.values() for v in row) else "#,##0")
    data.categories = names
    for key, row in values.items():
        data.add_series(key, row)
    types = {"bar": XL_CHART_TYPE.COLUMN_CLUSTERED, "line": XL_CHART_TYPE.LINE_MARKERS, "pie": XL_CHART_TYPE.PIE}
    chart = slide.shapes.add_chart(types[kind], *(Inches(v) for v in (x, y, w, h)), data).chart
    chart.font.size = Pt(14)
    single = len(values) == 1
    chart.has_title = single and "값" not in values
    if chart.has_title:
        chart.chart_title.text_frame.text = next(iter(values))
        chart.chart_title.text_frame.paragraphs[0].runs[0].font.size = Pt(16)
    chart.has_legend = kind == "pie" or not single
    if chart.has_legend:
        chart.legend.position, chart.legend.include_in_layout = XL_LEGEND_POSITION.BOTTOM, False
    plot = chart.plots[0]
    if kind == "pie":
        plot.vary_by_categories = True
        for i in range(len(names)):                           # 조각마다 색을 적어 두어야 어느 프로그램에서나 색이 갈린다
            fill = plot.series[0].points[i].format.fill
            fill.solid()
            fill.fore_color.rgb = RGBColor.from_string(ACCENTS[i % len(ACCENTS)])
    if kind == "pie" or len(names) * len(values) <= 12:
        plot.has_data_labels = True
        labels = plot.data_labels
        labels.font.size = Pt(12)
        if kind == "pie":
            labels.show_percentage, labels.show_value = True, False
            labels.number_format, labels.number_format_is_linked = "0%", False
            labels.position = XL_LABEL_POSITION.OUTSIDE_END
        else:
            labels.number_format_is_linked, labels.show_value = True, True
            labels.position = XL_LABEL_POSITION.OUTSIDE_END if kind == "bar" else XL_LABEL_POSITION.ABOVE
    if kind != "pie":
        if kind == "bar":
            plot.gap_width = 70
        axis = chart.value_axis
        axis.major_gridlines.format.line.color.rgb = RGBColor.from_string("D9DEE7")
        axis.format.line.fill.background()
        axis.tick_labels.number_format, axis.tick_labels.number_format_is_linked = "#,##0.##" if data.number_format != "#,##0" else "#,##0", False
        if kind == "bar" and all(v is None or v >= 0 for row in values.values() for v in row):
            axis.minimum_scale = 0


def _ppt_picture(slide, path, x, y, w, h):
    from pptx.util import Inches
    pic = slide.shapes.add_picture(_picture(path), 0, 0)
    ratio = min(Inches(w) / pic.width, Inches(h) / pic.height)
    pic.width, pic.height = int(pic.width * ratio), int(pic.height * ratio)
    pic.left, pic.top = int(Inches(x) + (Inches(w) - pic.width) / 2), int(Inches(y) + (Inches(h) - pic.height) / 2)


def _spec(n, item):
    if isinstance(item, (list, tuple)) and len(item) == 2:   # ("제목", [내용])
        item = {"제목": item[0], "내용": item[1]}
    if not isinstance(item, dict):
        raise ValueError(f'{n}번째 슬라이드는 {{"제목": "...", "내용": ["...", "..."]}} 모양이어야 합니다.')
    out = {}
    for key, value in item.items():
        name = KEYS.get(key, key)
        if name not in KEYS.values():
            raise ValueError(f"{n}번째 슬라이드에 모르는 이름 '{key}' 이 있습니다. 쓸 수 있는 이름: {KNOWN}.")
        out[name] = value
    if not out.get("title") and not out.get("section"):
        raise ValueError(f'{n}번째 슬라이드에 "제목" 이 없습니다.')
    out = {k: v for k, v in out.items() if v is not None}
    if out.get("section") and set(out) - {"section", "body", "notes"}:
        raise ValueError(f'{n}번째 슬라이드의 "구역" 에는 "내용" 과 "노트" 만 함께 쓸 수 있습니다. 나머지는 다음 슬라이드에 "제목" 과 함께 넣는다.')
    two = "left" in out or "right" in out
    if two and "body" in out:
        raise ValueError(f'{n}번째 슬라이드에 "왼쪽"/"오른쪽" 과 "내용" 을 함께 넣을 수 없습니다. 내용을 왼쪽이나 오른쪽에 넣거나 슬라이드를 나눈다.')
    if sum(k in out for k in ("table", "chart", "picture")) + two > 1:
        raise ValueError(f"{n}번째 슬라이드에 표·차트·그림·왼쪽/오른쪽을 함께 넣을 수 없습니다. 슬라이드를 나눈다.")
    return out


def _pages(prs, s):
    """슬라이드 하나(내용이 많으면 여러 장)를 만든다."""
    from pptx.util import Inches, Pt
    if s.get("section"):
        items = _items(s.get("body"))
        slide = _slide(prs, 2, s["section"], () if items else (1,))
        if items:
            slide.placeholders[1].text_frame.text = _clean(" ".join(t for _, t in items))
        return [slide]
    items = _items(s.get("body"))
    room, high = WIDE * 72 - 15, HIGH * 72 - 8
    plans = []                                            # 한 장마다 (레이아웃, 뺄 칸, 그리는 함수)

    def write(items):                                     # 글만 있는 장. 길면 여러 장
        size = _fit(items, room, high)
        chunks = [items] if size else _split(items, room, high)
        size = size or min(_fit(chunk, room, high) or 16 for chunk in chunks)
        for chunk in chunks:
            plans.append((1, (), lambda slide, chunk=chunk: _fill(slide.placeholders[1].text_frame, chunk, size)))

    def box(slide, items, size, x, w, h):
        b = slide.placeholders[1]
        b.left, b.top, b.width, b.height = Inches(x), Inches(TOP), Inches(w), int(h)
        _fill(b.text_frame, items, size)

    if "left" in s or "right" in s:
        width = (WIDE - 0.5) / 2 * 72 - 15
        sides = [_items(s.get(k)) for k in ("left", "right")]
        parts = [[v] if _fit(v, width, high) else _split(v, width, high) for v in sides]
        size = min(_fit(v, width, high) or 16 for part in parts for v in part)
        for k in range(max(map(len, parts))):
            pair = [part[k] if k < len(part) else [] for part in parts]

            def two(slide, pair=pair):
                for idx, v in enumerate(pair, 1):
                    if v:
                        _fill(slide.placeholders[idx].text_frame, v, size)
            plans.append((3, tuple(i for i, v in enumerate(pair, 1) if not v and k), two))

    elif "chart" in s or "picture" in s:
        w = 7.6 if items else WIDE                        # 옆의 글이 길면 차트를 조금 줄여 한 장에 담는다
        w = next((v for v in (7.6, 6.5, 5.5) if _fit(items, (WIDE - v - 0.4) * 72 - 15, high)), w) if items else w
        side = WIDE - w - 0.4
        beside, rest = items, []
        if items and not _fit(items, side * 72 - 15, high):   # 옆에 다 못 들어가는 글은 다음 장으로
            beside, *more = _split(items, side * 72 - 15, high)
            rest = [v for page in more for v in page]

        def show(slide):
            if beside:
                box(slide, beside, _fit(beside, side * 72 - 15, high) or 16, LEFT + w + 0.4, side, Inches(HIGH))
            if "chart" in s:
                _ppt_chart(slide, s["chart"], LEFT, TOP, w, HIGH)
            else:
                _ppt_picture(slide, s["picture"], LEFT, TOP, w, HIGH)
        plans.append((1 if items else 5, (), show))
        if rest:
            write(rest)

    elif "table" in s:
        rows = _table(s["table"])
        text = _height(items, 18, room) + 14 if items else 0
        if len(rows[0]) > 50:
            raise ValueError(f"표의 열이 {len(rows[0])}개라 슬라이드에 넣을 수 없습니다. 필요한 열만 남기거나 표를 나눈다.")
        if text > high * 0.45:                            # 설명이 길면 표와 다른 장에
            write(items)
            items, text = [], 0
        tries = [(z, *_shares(rows, z, WIDE * 72, 15)) for z in (16, 14, 12, 10)]
        good = [(z, w) for z, w, whole in tries if whole and z > 10]
        if not good:
            _notice(f"'{_clean(s['title'])}' 표의 열이 {len(rows[0])}개라 글자가 10pt 로 작습니다. 꼭 필요한 열만 남기거나 표를 나눈다.")
            good = [tries[-1][:2]]
        size, widths = next(((z, w) for z, w in good if sum(_row_heights(rows, z, w)) <= high - text),
                            next(((z, w) for z, w in good if z <= 14), good[0]))
        heights, sides = _row_heights(rows, size, widths), _sides(rows)
        chunks, used = [[]], heights[0]
        for r in range(1, len(rows)):                     # 긴 표는 머리글을 되풀이하며 다음 장으로
            limit = high - (text if len(chunks) == 1 else 0)
            if chunks[-1] and used + heights[r] > limit:
                chunks.append([])
                used = heights[0]
            chunks[-1].append(r)
            used += heights[r]
        for k, chunk in enumerate(chunks):
            def grid(slide, chunk=chunk, lead=items if k == 0 else []):
                if lead:
                    box(slide, lead, 18, LEFT, WIDE, Pt(text))
                _ppt_table(slide, [rows[0]] + [rows[r] for r in chunk], TOP + (text / 72 if lead else 0), size,
                           [heights[0]] + [heights[r] for r in chunk], widths, sides)
            plans.append((1 if items and k == 0 else 5, (), grid))

    else:
        write(items)

    out = []
    for k, (layout, drop, draw) in enumerate(plans, 1):
        out.append(_slide(prs, layout, _clean(s["title"]) + (f" ({k}/{len(plans)})" if len(plans) > 1 else ""), drop))
        draw(out[-1])
    return out


def ppt(name, title, subtitle, slides):
    """발표자료를 generated/ 에 만든다. slides 는 {"제목", "내용" 과 "표"·"차트"·"그림"·"왼쪽"/"오른쪽"·"노트"} 또는 {"구역"} 의 목록."""
    path = _out(name, ".pptx")
    specs = [_spec(n, s) for n, s in enumerate(slides, 1)]
    prs = new_ppt()
    lines = lambda v: _clean(v if isinstance(v, str) or not hasattr(v, "__iter__") else "\n".join(map(str, v)))
    if title:
        cover = _slide(prs, 0, title, () if subtitle else (1,))
        if subtitle:
            cover.placeholders[1].text_frame.text = lines(subtitle)
        prs.core_properties.title = _clean(title)[:255]
    for s in specs:
        made = _pages(prs, s)
        if len(made) > 1:
            print(f"내용이 많아 {len(made)}장으로 나눔: {_clean(s['title'])}")
        if s.get("notes"):
            made[0].notes_slide.notes_text_frame.text = lines(s["notes"])
    _save(prs, path)
    print(f"슬라이드 {len(prs.slides)}장")
    check(path)
    return path


# ---------------------------------------------------------------- 점검

def check(path):
    """저장한 .docx/.pptx 에서 빈 칸, 남은 견본 글을 찾아 알리고 목록으로 돌려준다. 파워포인트는 넘치거나 겹친 글도 본다(크기는 어림)."""
    path = Path(path)
    if not path.is_file():
        raise ValueError(f"점검할 파일이 없습니다: {path}")
    found, texts, tables = (_check_ppt if path.suffix.lower() == ".pptx" else _check_word)(path)
    for where, text in texts:
        if SAMPLE.fullmatch(text.strip()):
            found.append(f"{where}: 견본 글이 남아 있습니다: '{text.strip()[:30]}'. 실제 내용으로 바꾼다.")
    for where, rows in tables:
        for c, name in enumerate(rows[0] if len(rows) > 2 else []):
            cells = [r[c].strip() if c < len(r) else "" for r in rows[1:]]
            gaps = [i for i, v in enumerate(cells) if not v and any(x.strip() for x in rows[i + 1]) and not _total(rows[i + 1])]
            if c == 0 and cells[0]:                       # 첫 열의 빈 칸은 위 칸과 같다는 뜻으로 비워 둔 것
                gaps = []
            # 모두 빈 열은 손으로 채울 칸(서명 등)이고, 비고는 비어 있어도 된다.
            if gaps and any(cells) and not re.search(r"비고|참고|메모", name):
                found.append(f"{where}: 표의 '{name or c + 1}' 열에 빈 칸이 {len(gaps)}개 있습니다 ({gaps[0] + 1}번째 내용 줄). "
                             f"아는 값이면 넣고, 모르면 지어내지 말고 {ASK} 로 쓴다.")
    for line in found:
        print(f"[알림] {line}")
    if _said:                                             # 만드는 동안 나온 알림이 있는데 끝난 것으로 읽히지 않게 한다
        print("점검: 위의 [알림] 을 고쳐 다시 실행한다. 일부러 그렇게 둔 것이면 사용자에게 알린다.")
    elif not found:
        print("점검: 고칠 것 없음")
    _said.clear()
    asks = sum(len(ASKED.findall(v)) for v in [t for _, t in texts] + [v for _, rows in tables for r in rows for v in r])
    if asks:
        print(f"{ASK} 가 {asks}곳 있습니다. 지어서 채우지 말고, 사용자가 채울 곳이라고 답에 알린다.")
    return found


def _check_word(path):
    from docx import Document
    doc = Document(str(path))
    texts = [("본문", p.text) for p in doc.paragraphs if p.text.strip()]
    tables = [(f"표 {i}", [[c.text for c in r.cells] for r in t.rows]) for i, t in enumerate(doc.tables, 1)]
    found = [] if tables or any(p.style.name != "Title" and p.text.strip() for p in doc.paragraphs) else ["문서에 내용이 없습니다."]
    heads = [(p.style.name.startswith("Heading"), p.text) for p in doc.paragraphs if p.text.strip()]
    if heads and heads[-1][0] and doc.element.body.xpath("./w:p[normalize-space(.)] | ./w:tbl")[-1].tag.endswith("}p"):
        found.append(f"본문: 마지막 제목 '{heads[-1][1][:30]}' 아래에 내용이 없습니다.")
    return found, texts, tables


def _size_of(shape, paragraph, slide):
    """글자 크기(pt). 글 조각 → 레이아웃 → 마스터 차례로 찾는다."""
    from pptx.oxml.ns import qn
    for r in paragraph.runs:
        if r.font.size:
            return r.font.size.pt
    level = f"a:lvl{paragraph.level + 1}pPr"
    if not shape.is_placeholder:
        return 18
    idx, kind = shape.placeholder_format.idx, shape.placeholder_format.type
    title = kind is not None and "TITLE" in str(kind) and "SUB" not in str(kind)
    spots = [s._element.txBody.find(qn("a:lstStyle")) for s in slide.slide_layout.placeholders if s.placeholder_format.idx == idx]
    styles = slide.slide_layout.slide_master._element.find(qn("p:txStyles"))
    for style in [*spots, styles.find(qn("p:titleStyle" if title else "p:bodyStyle"))]:
        ppr = style.find(qn(level)) if style is not None else None
        run = ppr.find(qn("a:defRPr")) if ppr is not None else None
        if run is not None and run.get("sz"):
            return int(run.get("sz")) / 100
    return 18


def _table_height(table):
    """표의 실제 높이(EMU). 적힌 줄 높이보다 글이 크면 파워포인트가 줄을 키운다."""
    total = 0
    for row in table.rows:
        tall = row.height
        for c, cell in enumerate(row.cells):
            if cell.is_spanned or (cell.is_merge_origin and cell.span_height > 1):
                continue
            width = sum(table.columns[k].width for k in range(c, c + (cell.span_width if cell.is_merge_origin else 1)))
            width = (width - cell.margin_left - cell.margin_right) / 12700
            need = 0.0
            for p in cell.text_frame.paragraphs:
                size = next((r.font.size.pt for r in p.runs if r.font.size), 18)
                need += _lines(p.text.replace("\v", "\n"), size, max(width, size), any(r.font.bold for r in p.runs)) * size * 1.33
            tall = max(tall, int(need * 12700) + cell.margin_top + cell.margin_bottom)
        total += tall
    return total


def _hit(a, b):
    """두 자리 (이름, 종류, 왼쪽, 위, 오른쪽, 아래) 가 0.1인치 넘게 겹치나. 차트나 도형 안에 얹은 이름표는 뺀다."""
    if min(a[4], b[4]) - max(a[2], b[2]) <= 91440 or min(a[5], b[5]) - max(a[3], b[3]) <= 91440:
        return False
    for outer, inner in ((a, b), (b, a)):
        inside = inner[2] >= outer[2] and inner[3] >= outer[3] and inner[4] <= outer[4] and inner[5] <= outer[5]
        if inside and outer[1] in ("chart", "shape") and inner[1] in ("text", "shape"):
            return False
    return True


def _check_ppt(path):
    from pptx import Presentation
    from pptx.enum.shapes import MSO_SHAPE_TYPE
    prs = Presentation(str(path))
    found, texts, tables = [], [], []
    ratio = prs.slide_master._element.xpath("./p:txStyles/p:bodyStyle/a:lvl1pPr/a:lnSpc/a:spcPct/@val")
    spacing = int(ratio[0]) / 100000 if ratio else 1
    for n, slide in enumerate(prs.slides, 1):
        where, seen, areas = f"{n}번 슬라이드", 0, []
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame is not None:
            texts += [(f"{where} 노트", v) for v in slide.notes_slide.notes_text_frame.text.split("\n") if v.strip()]
        for s in slide.shapes:
            if s.is_placeholder and s.placeholder_format.idx in (10, 11, 12):       # 날짜, 바닥글, 쪽 번호
                continue
            if s.left is None:
                continue
            grid = getattr(s, "has_table", False) and s.has_table
            tall = max(s.height, _table_height(s.table)) if grid else s.height
            if s.left < 0 or s.top < 0 or s.left + s.width > prs.slide_width + 9525 or s.top + tall > prs.slide_height + 9525:
                found.append(f"{where}: '{s.name}' 이 슬라이드 밖으로 나갑니다. 표의 줄이나 글을 줄이거나 슬라이드를 나눈다.")
            if grid:
                seen += 1
                areas.append((s.name, "table", s.left, s.top, s.left + s.width, s.top + tall))
                tables.append((where, [[c.text for c in r.cells] for r in s.table.rows]))
                continue
            if not s.has_text_frame:
                seen += 1
                if getattr(s, "has_chart", False) and s.has_chart:
                    areas.append((s.name, "chart", s.left, s.top, s.left + s.width, s.top + s.height))
                continue
            frame = s.text_frame
            if not frame.text.strip():
                if s.is_placeholder:
                    seen += 1
                    found.append(f"{where}: 빈 칸이 있습니다 ({s.name}). 내용을 넣거나 그 칸을 지운다.")
                continue
            seen += s != slide.shapes.title
            texts += [(where, p.text) for p in frame.paragraphs if p.text.strip()]
            need, title = 0.0, s == slide.shapes.title
            body = s.is_placeholder and not title and slide.slide_layout.name not in ("Title Slide", "Section Header")
            for i, p in enumerate(frame.paragraphs):
                size = _size_of(s, p, slide)
                bullet = 27 + 30 * p.level if body else 0
                need += _lines(p.text, size, max(s.width / 12700 - 15 - bullet, size), title) * size * 1.33 * (spacing if body else 1)
                need += (5 if p.level else 10) * (body and i > 0)
            slack = 0 if s.is_placeholder else size * 0.5     # 글상자는 조금 넘어도 가려지지 않는다
            if need > (s.height / 12700 - 7) * 1.04 + slack and s.height > 0:
                found.append(f"{where}: '{frame.text.strip()[:20]}…' 글이 칸보다 깁니다. 문장을 줄이거나 슬라이드를 나눈다.")
            end = s.height if title else min(s.height or need * 12700, int((need + 7) * 12700))
            kind = "title" if title else "shape" if not s.is_placeholder and s.shape_type == MSO_SHAPE_TYPE.AUTO_SHAPE else "text"
            areas.append((" ".join(frame.text.split())[:15], kind, s.left, s.top, s.left + s.width, s.top + end))
        for i, a in enumerate(areas):                     # 글·표·차트끼리 0.1인치 넘게 겹치면 읽을 수 없다
            hit = next((b for b in areas[i + 1:] if _hit(a, b)), None)
            if hit:
                found.append(f"{where}: '{a[0]}' 와 '{hit[0]}' 이 겹칩니다. 자리를 옮긴다(칸의 자리를 바꿀 때는 left, top, width, height 를 모두 준다).")
        if not seen and slide.slide_layout.name not in ("Title Slide", "Section Header"):
            found.append(f"{where}: 제목만 있고 내용이 없습니다.")
    return found, texts, tables
