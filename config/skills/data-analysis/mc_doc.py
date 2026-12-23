"""워드(.docx)와 파워포인트(.pptx)를 만든다. 모델은 내용만 주고, 용지·글꼴·색·표 모양·글자 크기는 여기서 맡는다.

    import mc_doc
    mc_doc.word("보고서.docx", "문서 제목", [글(마크다운) 또는 표, ...])
    mc_doc.ppt("발표자료.pptx", "발표 제목", "부제", [{"제목": ..., "내용": [...]}, ...])

저장하면서 check() 로 넘친 글, 빈 칸, 남은 견본 글을 찾아 "[알림]" 으로 알려 준다. 모델이 고칠 것만 "[알림]" 이다.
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
ACCENTS = ("2F5597", "E07B39", "4C9F70", "C9A227", "7A5BA6", "5B9BD5")
PLAIN = re.compile(r"(코드|번호|연도|년도|년|월|일|id|no|year|month)$", re.I)      # 숫자라도 쉼표를 넣지 않는 열
TOTAL = re.compile(r"\s*(총|소|누)?\s*(합\s*계|계)\s*")
SAMPLE = re.compile(r"(문서|발표|슬라이드) 제목|핵심 문장 ?\d*|본문 문장\.?|항목 ?\d+|부제목.*|.*lorem ipsum.*|.*내용을 입력.*|TODO.*", re.I)
ASK = "[확인 필요]"
JUNK = re.compile(r"[\x00-\x08\x0b-\x1f\ufffe\uffff]")              # 문서에 넣을 수 없는 제어 문자 (PDF 에서 옮긴 글에 섞여 있다)


# ---------------------------------------------------------------- 공통

def _out(name, ext):
    p = Path(name)
    if p.suffix.lower() != ext:
        p = p.with_name(p.name + ext)
    if not p.is_absolute() and p.parts[:1] != ("generated",):
        p = Path("generated") / p
    p.parent.mkdir(parents=True, exist_ok=True)
    return p


def _save(doc, path):
    try:
        doc.save(str(path))
    except PermissionError:
        raise SystemExit(f"[안 됨] {path.name} 이 다른 프로그램에 열려 있어 저장하지 못했습니다. "
                         "사용자에게 그 파일을 닫아 달라고 한 뒤 다시 실행한다.") from None
    print(f"저장: {path.resolve()}")


def _picture(path):
    p = Path(path)
    for q in (p, Path("generated") / p):
        if q.is_file():
            return str(q)
    raise ValueError(f"그림 파일이 없습니다: {path}. 먼저 그림을 만들어 저장하고 그 경로를 준다.")


def _number(v):
    return hasattr(v, "__round__") and not isinstance(v, bool)


def _text(v, plain=False):
    """칸에 넣을 글. 숫자는 천 단위 쉼표."""
    if v is None or v != v:                       # None, NaN, NaT
        return ""
    if hasattr(v, "strftime"):
        return v.strftime("%Y-%m-%d")
    if plain and _number(v):
        return str(int(v)) if v == round(v) else str(v)
    if _number(v):
        return f"{int(v):,}" if v == round(v) else f"{v:,.{4 if abs(v) < 10 else 2}f}".rstrip("0").rstrip(".")
    return JUNK.sub("", str(v)).strip()


def _table(data):
    """표를 글자 칸으로. 데이터프레임, 줄의 목록(첫 줄이 머리글), 사전의 목록을 받는다."""
    if hasattr(data, "columns"):
        rows = [list(data.columns)] + [list(r) for r in data.itertuples(index=False)]
    else:
        rows = list(data)
        if rows and isinstance(rows[0], dict):
            keys = list(rows[0])
            rows = [keys] + [[r.get(k) for k in keys] for r in rows]
        if any(not isinstance(r, (list, tuple)) for r in rows):   # 글자 하나씩 칸이 되는 것을 막는다
            raise ValueError('표는 줄의 목록입니다. 예: [["구분", "금액"], ["매출", 1200]]. 워드에서는 글과 표를 [글, 표, 글] 처럼 한 목록에 담는다.')
        rows = [list(r) for r in rows]
    if len(rows) < 2:
        raise ValueError('표에는 머리글 줄과 내용 줄이 있어야 합니다. 예: [["구분", "금액"], ["매출", 1200]]')
    width = max(map(len, rows))
    short = [i for i, r in enumerate(rows) if len(r) != width]
    if short:
        print(f"[알림] 표의 칸 수가 줄마다 다릅니다 ({short[0] + 1}번째 줄: {len(rows[short[0]])}칸, 가장 긴 줄: {width}칸). 칸을 맞춘다.")
    head = [_text(v, True) for v in rows[0]] + [""] * (width - len(rows[0]))
    plain = [bool(PLAIN.search(h)) for h in head]
    return [head] + [[_text(v, plain[c]) for c, v in enumerate(r)] + [""] * (width - len(r)) for r in rows[1:]]


def _numeric(rows, c):
    cells = [r[c] for r in rows[1:] if r[c]]
    return bool(cells) and all(re.fullmatch(r"[-+△▲(]?\s*[₩$]?[\d,]+(\.\d+)?\s*[%)원명건개억만천]*", v) for v in cells)


def _bold(text):
    """'**굵게**' 를 (글, 굵게) 조각으로."""
    parts = re.split(r"\*\*(.+?)\*\*", JUNK.sub("", str(text)))
    return [(t, i % 2 == 1) for i, t in enumerate(parts) if t]


# ---------------------------------------------------------------- 글이 차지하는 크기 어림

def _width(text, size):
    """글의 폭(pt). 맑은 고딕의 폭을 어림한 값이다."""
    n = 0.0
    for ch in text:
        n += 0.95 if unicodedata.east_asian_width(ch) in "WF" else 0.32 if ch in " .,:;'|!()il" else 0.62 if ch.isupper() or ch.isdigit() else 0.55
    return n * size


def _lines(text, size, width):
    """단어 단위로 줄을 바꿀 때의 줄 수."""
    total = 0
    for part in str(text).split("\n") or [""]:
        used, lines = 0.0, 1
        for word in part.split(" "):
            w = _width(word, size)
            gap = _width(" ", size) if used else 0
            if used and used + gap + w > width:
                lines, used, gap = lines + 1, 0.0, 0
            if w > width:                         # 한 줄보다 긴 단어는 글자에서 잘린다
                lines += int(w // width)
                w %= width
            used += gap + w
        total += lines
    return total


def _shares(rows, size, total, least):
    """내용 길이에 맞춘 열 너비. 짧은 열도 읽을 수 있게, 긴 열이 다 차지하지 않게 한다."""
    want = [min(max(max(_width(r[c], size) for r in rows) + 16, least), total * 0.6) for c in range(len(rows[0]))]
    return [w * total / sum(want) for w in want]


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
    if len(rows[0]) > 8 and s.page_width < s.page_height:
        print(f"[알림] 표의 열이 {len(rows[0])}개라 세로 용지에서 칸이 좁습니다. mc_doc.word(..., landscape=True) 로 가로 용지에 만든다.")
    widths = _shares(rows, 10, room, 40)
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
    sides = [WD_ALIGN_PARAGRAPH.LEFT if not _numeric(rows, c) else WD_ALIGN_PARAGRAPH.CENTER if PLAIN.search(h) else WD_ALIGN_PARAGRAPH.RIGHT
             for c, h in enumerate(rows[0])]
    for c, w in enumerate(widths):
        t.columns[c].width = Pt(w)
    for r, row in enumerate(t.rows):
        trpr = row._tr.get_or_add_trPr()
        trpr.append(OxmlElement("w:cantSplit"))
        if r == 0:
            trpr.append(OxmlElement("w:tblHeader"))
        strong = r == 0 or bool(TOTAL.fullmatch(rows[r][0]))
        for c, cell in enumerate(row.cells):
            cell.width, cell.vertical_alignment = Pt(widths[c]), WD_CELL_VERTICAL_ALIGNMENT.CENTER
            p = cell.paragraphs[0]
            p.paragraph_format.space_before = p.paragraph_format.space_after = Pt(2)
            p.paragraph_format.line_spacing = 1.1
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER if r == 0 else sides[c]
            _word_runs(p, rows[r][c])
            for run in p.runs:
                run.font.size = Pt(10)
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
    i = 0
    while i < len(lines):
        raw = lines[i]
        line = raw.strip().removeprefix("> ")
        i += 1
        if not line or re.fullmatch(r"[-*_]{3,}|```\w*", line):
            continue
        if line.startswith("|"):
            block = [line]
            while i < len(lines) and lines[i].strip().startswith("|"):
                block.append(lines[i].strip())
                i += 1
            rows = [[c.strip().replace("\\|", "|") for c in re.split(r"(?<!\\)\|", b.strip("|"))] for b in block]
            add_table(doc, [r for r in rows if not all(re.fullmatch(r":?-+:?", c) for c in r)])
            continue
        if m := re.match(r"(#{1,6})\s+(.*)", line):
            doc.add_heading(m[2].replace("**", "").strip(), min(len(m[1]), 3))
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
                note.add_run(m[1]).font.size = Pt(9.5)
        elif line == "[쪽 나눔]":
            doc.add_page_break()
        elif m := re.match(r"[-*•]\s+(.*)", line):
            deep = len(raw) - len(raw.lstrip(" \t")) >= 2
            p = doc.add_paragraph(style="List Bullet 2" if deep else "List Bullet")
            p.paragraph_format.space_after = Pt(3)
            _word_runs(p, m[1])
        elif m := re.match(r"(\d{1,2}[.)]|[가나다라마바사아자차카타파하][.)]|[①-⑳])\s+(.*)", line):
            # 번호는 쓴 그대로 둔다. 워드의 자동 번호는 앞 목록의 번호를 이어받아 틀어진다.
            p = doc.add_paragraph()
            f = p.paragraph_format
            deep = len(raw) - len(raw.lstrip(" \t")) >= 2
            f.left_indent, f.first_line_indent, f.space_after = Mm(13 if deep else 7), Mm(-6), Pt(3)
            f.tab_stops.add_tab_stop(f.left_indent)
            _word_runs(p, f"{m[1]}\t{m[2]}")
        else:
            _word_runs(doc.add_paragraph(), line)


def word(name, title, body, landscape=False):
    """워드 문서를 generated/ 에 만든다. body 는 글(마크다운) 하나, 또는 글과 표(목록·데이터프레임)를 순서대로 담은 목록."""
    path = _out(name, ".docx")
    doc = new_word(landscape)
    if title:
        doc.add_heading(str(title), 0)
        doc.core_properties.title = str(title)
    if isinstance(body, str) or hasattr(body, "columns"):
        body = [body]
    for part in body:
        if isinstance(part, str):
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
    for key, value in {"dk2": NAVY, "lt2": PALE, **{f"accent{i}": c for i, c in enumerate(ACCENTS, 1)}}.items():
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
    if isinstance(value, str):
        value = value.split("\n")
    out = []
    for v in value:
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
    """16pt 로도 넘치는 항목들을 여러 장으로 나눈다. 하위 항목은 위 항목과 함께 둔다."""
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


def _fill(frame, items, size=None):
    from pptx.util import Pt
    for i, (level, text) in enumerate(items):
        p = frame.paragraphs[0] if i == 0 else frame.add_paragraph()
        p.level = level
        for part, strong in _bold(text):
            r = p.add_run()
            r.text = part
            if strong:
                r.font.bold = True
            if size and size != 20:                       # 문단(p.font)이 아니라 글 조각에 준다
                r.font.size = Pt(size - 2 * level)


def _slide(prs, layout, title, drop=()):
    from pptx.util import Pt
    slide = prs.slides.add_slide(prs.slide_layouts[layout])
    shape = slide.shapes.title
    shape.text_frame.text = str(title).replace("**", "")
    if layout not in (0, 2):
        width = WIDE * 72 - 15
        size = next((s for s in (28, 24, 22) if _lines(title, s * 1.05, width) == 1), 22)
        if size != 28:
            for r in shape.text_frame.paragraphs[0].runs:
                r.font.size = Pt(size)
    for s in list(slide.placeholders):
        if s.placeholder_format.idx in drop:
            s._element.getparent().remove(s._element)
    if layout != 0:                                       # 쪽 번호: python-pptx 는 레이아웃의 쪽 번호 칸을 옮겨 오지 않는다
        for s in prs.slide_layouts[layout].placeholders:
            if s.placeholder_format.idx == 12:
                slide.shapes._spTree.append(copy.deepcopy(s._element))
    return slide


def _ppt_table(slide, rows, top, size, heights):
    from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
    from pptx.util import Inches, Pt
    widths = _shares(rows, size, WIDE * 72, 60)
    shape = slide.shapes.add_table(len(rows), len(rows[0]), Inches(LEFT), Inches(top), Inches(WIDE), Pt(sum(heights)))
    t = shape.table
    sides = [PP_ALIGN.LEFT if not _numeric(rows, c) else PP_ALIGN.CENTER if PLAIN.search(h) else PP_ALIGN.RIGHT for c, h in enumerate(rows[0])]
    for c, w in enumerate(widths):
        t.columns[c].width = Pt(w)
    for r, row in enumerate(rows):
        t.rows[r].height = Pt(heights[r])
        strong = r == 0 or bool(TOTAL.fullmatch(row[0]))
        for c, text in enumerate(row):
            cell = t.cell(r, c)
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            p = cell.text_frame.paragraphs[0]
            p.alignment = PP_ALIGN.CENTER if r == 0 else sides[c]
            for part, bold in _bold(text):
                run = p.add_run()
                run.text, run.font.size = part, Pt(size)
                run.font.bold = True if strong or bold else None


def _row_heights(rows, size):
    widths = _shares(rows, size, WIDE * 72, 60)
    return [max(_lines(v.replace("**", ""), size * (1.05 if r == 0 else 1), w - 15) for v, w in zip(row, widths)) * size * 1.33 + 12
            for r, row in enumerate(rows)]


def _chart_data(spec):
    """차트 → (종류, 이름들, {계열: 숫자들}). 데이터프레임, 또는 {"종류": "막대", "이름": [...], "값": {"매출": [...]}}."""
    kind = "막대"
    if isinstance(spec, dict):
        kind = spec.get("종류", spec.get("kind", kind))
        spec = spec.get("표", spec)
    if hasattr(spec, "columns"):
        import mc_data as mc
        import pandas as pd
        with contextlib.redirect_stdout(io.StringIO()):   # 합계 줄은 늘 빼므로 알림이 필요 없다
            df = mc.drop_total_rows(spec)
        nums = [c for c in df.columns if pd.api.types.is_numeric_dtype(df[c]) and not PLAIN.search(str(c))]
        label = next((c for c in df.columns if c not in nums), None)
        names, values = ([] if label is None else [_text(v, True) for v in df[label]]), {str(c): df[c].tolist() for c in nums}
    else:
        names, values = list(spec.get("이름", spec.get("labels", []))), spec.get("값", spec.get("values", {}))
        if not isinstance(values, dict):
            values = {"값": list(values)}
    kinds = {"막대": "bar", "세로막대": "bar", "column": "bar", "꺾은선": "line", "선": "line", "원": "pie", "원형": "pie", "파이": "pie"}
    kind = kinds.get(str(kind).replace(" ", ""), kind)
    if kind not in ("bar", "line", "pie"):
        raise ValueError(f'차트 종류는 "막대", "꺾은선", "원" 중 하나입니다 (받은 것: {kind}).')
    if not names or not values:
        raise ValueError('차트에는 이름과 값이 있어야 합니다. 예: {"종류": "막대", "이름": ["서울", "부산"], "값": {"매출": [120, 80]}}')
    for key, row in values.items():
        if len(row) != len(names):
            raise ValueError(f"차트의 이름은 {len(names)}개인데 '{key}' 값은 {len(row)}개입니다. 개수를 맞춘다.")
        bad = next((v for v in row if v is not None and not _number(v)), None)
        if bad is not None:
            raise ValueError(f"차트의 '{key}' 값에 숫자가 아닌 것이 있습니다: {bad!r}. 따옴표·쉼표·단위 없이 숫자로 준다.")
    values = {str(k): [None if v is None or v != v else float(v) for v in row] for k, row in values.items()}
    tops = {k: max((abs(v) for v in row if v is not None), default=0) for k, row in values.items()}
    small = [k for k, top in tops.items() if top * 200 < max(tops.values())]
    if small and kind != "pie":                               # 매출과 달성률처럼 크기가 다르면 작은 쪽은 보이지 않는다
        print(f"차트에서 뺌: {', '.join(small)} (다른 값보다 너무 작아 보이지 않는다. 필요하면 차트를 따로 만든다)")
        values = {k: row for k, row in values.items() if k not in small}
    return kind, [str(n) for n in names], values


def _ppt_chart(slide, spec, x, y, w, h):
    from pptx.chart.data import CategoryChartData
    from pptx.dml.color import RGBColor
    from pptx.enum.chart import XL_CHART_TYPE, XL_LABEL_POSITION, XL_LEGEND_POSITION
    from pptx.util import Inches, Pt

    kind, names, values = _chart_data(spec)
    data = CategoryChartData(number_format="#,##0.##" if any(v and v % 1 for row in values.values() for v in row) else "#,##0")
    data.categories = names
    for key, row in (list(values.items())[:1] if kind == "pie" else values.items()):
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
    both = [k for k in ("table", "chart", "picture", "left") if out.get(k) is not None]
    if len(both) > 1:
        raise ValueError(f"{n}번째 슬라이드에 표·차트·그림·왼쪽/오른쪽을 함께 넣을 수 없습니다. 슬라이드를 나눈다.")
    return out


def _pages(prs, s):
    """슬라이드 하나(내용이 많으면 여러 장)를 만든다."""
    if s.get("section"):
        items = _items(s.get("body"))
        slide = _slide(prs, 2, s["section"], () if items else (1,))
        if items:
            slide.placeholders[1].text_frame.text = " ".join(t for _, t in items)
        return [slide]
    title, items = str(s["title"]).strip(), _items(s.get("body"))
    room, high = WIDE * 72 - 15, HIGH * 72 - 8

    if s.get("left") is not None or s.get("right") is not None:
        slide = _slide(prs, 3, title)
        sides = [_items(s.get("left")), _items(s.get("right"))]
        width = (WIDE - 0.5) / 2 * 72 - 15
        size = min(_fit(v, width, high) or 16 for v in sides)
        for idx, v in enumerate(sides, 1):
            _fill(slide.placeholders[idx].text_frame, v, size)
        return [slide]

    if s.get("chart") is not None or s.get("picture") is not None:
        slide = _slide(prs, 1 if items else 5, title)
        w = 7.6 if items else WIDE
        if items:
            box = slide.placeholders[1]
            from pptx.util import Inches
            box.left, box.top, box.width, box.height = (Inches(v) for v in (LEFT + w + 0.4, TOP, WIDE - w - 0.4, HIGH))
            _fill(box.text_frame, items, _fit(items, (WIDE - w - 0.4) * 72 - 15, high) or 16)
        if s.get("chart") is not None:
            _ppt_chart(slide, s["chart"], LEFT, TOP, w, HIGH)
        else:
            _ppt_picture(slide, s["picture"], LEFT, TOP, w, HIGH)
        return [slide]

    if s.get("table") is not None:
        rows = _table(s["table"])
        if len(rows[0]) > 10:
            print(f"[알림] '{title}' 표의 열이 {len(rows[0])}개라 칸이 좁습니다. 꼭 필요한 열만 남기거나 표를 나눈다.")
        from pptx.util import Inches, Pt
        text = min(_height(items, 18, room) + 12, high * 0.5) if items else 0
        size = next((z for z in (16, 14, 12) if sum(_row_heights(rows, z)) <= high - text), 14)
        heights = _row_heights(rows, size)
        chunks, used = [[]], heights[0]
        for r in range(1, len(rows)):                     # 긴 표는 머리글을 되풀이하며 다음 장으로
            limit = high - (text if len(chunks) == 1 else 0)
            if chunks[-1] and used + heights[r] > limit:
                chunks.append([])
                used = heights[0]
            chunks[-1].append(r)
            used += heights[r]
        out = []
        for k, chunk in enumerate(chunks):
            lead = items if k == 0 else []
            slide = _slide(prs, 1 if lead else 5, title + (f" ({k + 1}/{len(chunks)})" if len(chunks) > 1 else ""))
            if lead:
                box = slide.placeholders[1]
                box.left, box.top, box.width, box.height = Inches(LEFT), Inches(TOP), Inches(WIDE), Pt(text)
                _fill(box.text_frame, lead, 18)
            _ppt_table(slide, [rows[0]] + [rows[r] for r in chunk], TOP + (text / 72 if lead else 0), size, [heights[0]] + [heights[r] for r in chunk])
            out.append(slide)
        return out

    size = _fit(items, room, high)
    chunks = [items] if size else _split(items, room, high)
    size = size or min(_fit(chunk, room, high) or 16 for chunk in chunks)
    out = []
    for k, chunk in enumerate(chunks):
        slide = _slide(prs, 1, title + (f" ({k + 1}/{len(chunks)})" if len(chunks) > 1 else ""))
        _fill(slide.placeholders[1].text_frame, chunk, size)
        out.append(slide)
    return out


def ppt(name, title, subtitle, slides):
    """발표자료를 generated/ 에 만든다. slides 는 {"제목", "내용" 과 "표"·"차트"·"그림"·"왼쪽"/"오른쪽"·"노트"} 또는 {"구역"} 의 목록."""
    path = _out(name, ".pptx")
    specs = [_spec(n, s) for n, s in enumerate(slides, 1)]
    prs = new_ppt()
    cover = _slide(prs, 0, title, () if subtitle else (1,))
    if subtitle:
        cover.placeholders[1].text_frame.text = subtitle if isinstance(subtitle, str) else "\n".join(map(str, subtitle))
    prs.core_properties.title = str(title)
    for s in specs:
        made = _pages(prs, s)
        if len(made) > 1:
            print(f"내용이 많아 {len(made)}장으로 나눔: {s['title']}")
        if s.get("notes"):
            notes = s["notes"]
            made[0].notes_slide.notes_text_frame.text = notes if isinstance(notes, str) else "\n".join(map(str, notes))
    _save(prs, path)
    print(f"슬라이드 {len(prs.slides)}장")
    check(path)
    return path


# ---------------------------------------------------------------- 점검

def check(path):
    """저장한 .docx/.pptx 에서 넘친 글, 빈 칸, 남은 견본 글을 찾아 알리고 목록으로 돌려준다. 글의 크기는 어림이다."""
    path = Path(path)
    found, texts, tables = (_check_ppt if path.suffix.lower() == ".pptx" else _check_word)(path)
    for where, text in texts:
        if SAMPLE.fullmatch(text.strip()):
            found.append(f"{where}: 견본 글이 남아 있습니다: '{text.strip()[:30]}'. 실제 내용으로 바꾼다.")
    for where, rows in tables:
        for c, name in enumerate(rows[0] if len(rows) > 2 else []):
            cells = [r[c].strip() if c < len(r) else "" for r in rows[1:]]
            gaps = [i for i, v in enumerate(cells) if not v and any(x.strip() for x in rows[i + 1]) and not TOTAL.fullmatch(rows[i + 1][0])]
            # 모두 빈 열은 손으로 채울 칸(서명 등)이고, 비고는 비어 있어도 된다.
            if gaps and any(cells) and not re.search(r"비고|참고|메모", name):
                found.append(f"{where}: 표의 '{name or c + 1}' 열에 빈 칸이 {len(gaps)}개 있습니다 ({gaps[0] + 1}번째 내용 줄). "
                             f"아는 값이면 넣고, 모르면 지어내지 말고 {ASK} 로 쓴다.")
    for line in found:
        print(f"[알림] {line}")
    asks = sum(t.count(ASK) for _, t in texts) + sum(v.count(ASK) for _, rows in tables for r in rows for v in r)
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


def _check_ppt(path):
    from pptx import Presentation
    prs = Presentation(str(path))
    found, texts, tables = [], [], []
    for n, slide in enumerate(prs.slides, 1):
        where, seen = f"{n}번 슬라이드", 0
        for s in slide.shapes:
            if s.is_placeholder and s.placeholder_format.idx in (10, 11, 12):       # 날짜, 바닥글, 쪽 번호
                continue
            if s.left is None:
                continue
            if s.left < 0 or s.top < 0 or s.left + s.width > prs.slide_width + 9525 or s.top + s.height > prs.slide_height + 9525:
                found.append(f"{where}: '{s.name}' 이 슬라이드 밖으로 나갑니다. 표의 줄이나 글을 줄이거나 슬라이드를 나눈다.")
            if getattr(s, "has_table", False) and s.has_table:
                seen += 1
                tables.append((where, [[c.text for c in r.cells] for r in s.table.rows]))
                continue
            if not s.has_text_frame:
                seen += 1
                continue
            frame = s.text_frame
            if not frame.text.strip():
                if s.is_placeholder:
                    seen += 1
                    found.append(f"{where}: 빈 칸이 있습니다 ({s.name}). 내용을 넣거나 그 칸을 지운다.")
                continue
            seen += s != slide.shapes.title
            texts += [(where, p.text) for p in frame.paragraphs if p.text.strip()]
            need = 0.0
            for p in frame.paragraphs:
                size = _size_of(s, p, slide)
                bullet = 27 + 30 * p.level if s.is_placeholder and s != slide.shapes.title and slide.slide_layout.name not in ("Title Slide", "Section Header") else 0
                need += _lines(p.text, size, max(s.width / 12700 - 15 - bullet, size)) * size * 1.33 + (5 if p.level else 10) * bool(bullet)
            if need > (s.height / 12700 - 7) * 1.12 and s.height > 0:
                found.append(f"{where}: '{frame.text.strip()[:20]}…' 글이 칸보다 깁니다. 문장을 줄이거나 슬라이드를 나눈다.")
        if not seen and slide.slide_layout.name not in ("Title Slide", "Section Header"):
            found.append(f"{where}: 제목만 있고 내용이 없습니다.")
    return found, texts, tables
