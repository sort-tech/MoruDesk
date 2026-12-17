"""문서를 다른 형식으로 바꾼다. AI 가 변환 코드를 즉석에서 짜지 않도록 검증된 방법을 한곳에 모았다.

    mc-python -m mc_convert "보고서.hwp" generated/보고서.docx
    mc-python -m mc_convert "보고서.docx" .hwpx              (확장자만 주면 generated/보고서.hwpx)

한글 프로그램·MS 오피스 없이 되는 것
  한글(.hwp .hwpx) → 워드(.docx)      본문, 표(합친 칸 포함)
  워드(.docx) → 한글(.hwpx)           본문, 제목, 표(합친 칸 포함)
  .hwp → .hwpx                        모양·표·그림 그대로
그 PC 에 있는 MS 오피스나 한글로 하는 것 (없으면 사용자가 할 방법을 알려 준다)
  워드·엑셀·파워포인트·한글 → PDF
  .doc → .docx   .ppt → .pptx   .xls → .xlsx

바꿀 수 없으면 "[안 됨]" 으로 시작하는 안내를 내고 2 로 끝난다. 그 안내를 사용자에게 그대로 전한다.
"""
import argparse
import sys
import warnings
import zipfile
from pathlib import Path

HWP = (".hwp", ".hwpx")
OLE = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"      # 예전 오피스 형식, 암호 걸린 .docx/.xlsx/.pptx, .hwp 가 쓰는 묶음 파일


class Refused(Exception):
    """이 PC 에서 바꿀 수 없다. 메시지는 사용자에게 그대로 전할 안내다."""


# ---------------------------------------------------------------- 잠긴 문서

def check_locked(src):
    """배포용·암호·DRM 문서면 Refused. 열어 보기 전에 알려 주어야 엉뚱한 오류(모듈 없음 등)로 헤매지 않는다."""
    ext = src.suffix.lower()
    head = src.read_bytes()[:8]
    if ext in (".docx", ".xlsx", ".xlsm", ".pptx") and head == OLE:
        raise Refused(f"{src.name} 는 암호가 걸린 문서라 열 수 없습니다. 프로그램에서 암호를 넣어 연 뒤, "
                      "암호를 지운 사본을 '다른 이름으로 저장' 해서 주세요.")
    if ext == ".hwpx" and zipfile.is_zipfile(src):
        with zipfile.ZipFile(src) as z:
            names = z.namelist()
            manifest = z.read("META-INF/manifest.xml").decode("utf-8", "replace") if "META-INF/manifest.xml" in names else ""
        if "encryption-data" in manifest:
            raise Refused(f"{src.name} 는 암호가 걸린 한글 문서라 열 수 없습니다. 한글에서 암호를 넣어 연 뒤, "
                          "암호를 지운 사본을 저장해서 주세요.")


def open_hwp(src):
    from hwpx import HwpxDocument
    from hwpx.errors import HwpxError
    check_locked(src)
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            return HwpxDocument.open(str(src))
    except HwpxError as e:
        code = getattr(e, "code", "")
        if code == "hwp5-distribution":
            raise Refused(f"{src.name} 는 배포용 한글 문서라 본문이 암호화돼 있어 열 수 없습니다. "
                          "문서를 만든 곳에서 일반 문서(배포용 아님)를 받아 주세요.") from None
        if code in ("hwp5-password", "open-encrypted"):
            raise Refused(f"{src.name} 는 암호가 걸린 한글 문서라 열 수 없습니다. 한글에서 암호를 넣어 연 뒤, "
                          "암호를 지운 사본을 저장해서 주세요.") from None
        if code == "hwp5-drm":
            raise Refused(f"{src.name} 는 보안(DRM)이 걸린 문서라 열 수 없습니다. 보안을 푼 사본을 받아 주세요.") from None
        raise


# ---------------------------------------------------------------- 한글 ↔ 워드 (프로그램 없이)

def hwp_to_docx(src, dst):
    from docx import Document
    hw = open_hwp(src)
    out = Document()
    tables = 0
    for p in hw.paragraphs:                          # 본문 순서대로
        if p.text.strip():
            out.add_paragraph(p.text)
        for t in p.tables:                           # 이 문단 안에 있는 표
            w = out.add_table(rows=t.row_count, cols=t.column_count)
            w.style = "Table Grid"
            for g in t.iter_grid():
                if not g.is_anchor:                  # 합친 칸은 첫 칸에서 한 번만
                    continue
                (r, c), (rs, cs) = g.anchor, g.span
                cell = w.cell(r, c)
                if rs > 1 or cs > 1:
                    cell = cell.merge(w.cell(r + rs - 1, c + cs - 1))
                cell.text = g.cell.text
            tables += 1
    out.save(dst)
    return f"문단 {sum(1 for p in out.paragraphs if p.text.strip())}, 표 {tables}"


def docx_to_hwpx(src, dst):
    from docx import Document
    from docx.table import Table
    from hwpx import HwpxDocument
    check_locked(src)
    doc = Document(str(src))
    out = HwpxDocument.new()
    paras = tables = 0
    for block in doc.iter_inner_content():          # 본문 순서대로
        if isinstance(block, Table):
            _table_to_hwpx(block, out)
            tables += 1
            continue
        text = block.text
        style = (block.style.name if block.style is not None else "") or ""
        level = _heading_level(style)
        if level and text.strip():
            out.add_heading(text, level)
        else:
            out.add_paragraph(text)
        paras += bool(text.strip())
    out.save(str(dst))
    pictures = len(doc.inline_shapes)
    return f"문단 {paras}, 표 {tables}" + (f", 그림 {pictures}개는 옮기지 않음" if pictures else "")


def _heading_level(style):
    for word in ("Heading ", "제목 "):
        if style.startswith(word) and style[len(word):].strip().isdigit():
            return min(int(style[len(word):]), 6)
    return 0


def _table_to_hwpx(table, out):
    rows, cols = len(table.rows), len(table.columns)
    t = out.add_table(rows, cols)
    boxes = {}                                       # 같은 칸(합친 칸)이 차지한 자리
    for r in range(rows):
        for c in range(cols):
            try:
                tc = table.cell(r, c)._tc
            except IndexError:                       # 행마다 칸 수가 다른 표
                continue
            r1, c1, r2, c2, cell = boxes.get(id(tc), (r, c, r, c, table.cell(r, c)))
            boxes[id(tc)] = (min(r1, r), min(c1, c), max(r2, r), max(c2, c), cell)
    for r1, c1, r2, c2, cell in boxes.values():
        if (r2, c2) != (r1, c1):
            t.merge_cells(r1, c1, r2, c2)
        if cell.text:
            t.set_cell_text(r1, c1, cell.text)


def hwp_to_hwpx(src, dst):
    open_hwp(src).save(str(dst))
    return "모양·표·그림 그대로"


# ---------------------------------------------------------------- 오피스·한글 프로그램으로

def _app(progid):
    """따로 띄운 프로그램(사용자가 열어 둔 창은 건드리지 않는다). 없으면 None."""
    try:
        import win32com.client as win32
        return win32.DispatchEx(progid)
    except Exception:
        return None


def by_word(src, dst, fmt):                         # fmt: 17 PDF, 16 docx
    app = _app("Word.Application")
    if app is None:
        return False
    try:
        app.Visible, app.DisplayAlerts = False, 0
        # 암호가 걸린 문서는 암호 창을 띄우는 대신 오류가 나게 엉뚱한 암호를 준다(암호 없는 문서는 무시한다)
        d = app.Documents.Open(str(src), False, True, False, "x-no-password")
        try:
            d.SaveAs2(str(dst), fmt)
        finally:
            d.Close(0)
    except Exception as e:
        raise Refused(f"워드로 {src.name} 를 바꾸지 못했습니다 ({_short(e)}). 암호가 걸렸으면 암호를 지운 사본을 주세요.") from None
    finally:
        app.Quit()
    return True


def by_excel(src, dst, fmt):                        # fmt: "pdf" 또는 51(xlsx)
    app = _app("Excel.Application")
    if app is None:
        return False
    try:
        app.Visible, app.DisplayAlerts = False, False
        wb = app.Workbooks.Open(str(src), 0, True, 5, "x-no-password")   # 5 는 글 파일에만 쓰이는 자리
        try:
            wb.ExportAsFixedFormat(0, str(dst)) if fmt == "pdf" else wb.SaveAs(str(dst), fmt)
        finally:
            wb.Close(False)
    except Exception as e:
        raise Refused(f"엑셀로 {src.name} 를 바꾸지 못했습니다 ({_short(e)}). 암호가 걸렸으면 암호를 지운 사본을 주세요.") from None
    finally:
        app.Quit()
    return True


def by_powerpoint(src, dst, fmt):                   # fmt: 32 PDF, 24 pptx
    app = _app("PowerPoint.Application")
    if app is None:
        return False
    try:
        pr = app.Presentations.Open(str(src), True, False, False)   # 읽기 전용, 창 없이
        try:
            pr.SaveAs(str(dst), fmt)
        finally:
            pr.Close()
    except Exception as e:
        raise Refused(f"파워포인트로 {src.name} 를 바꾸지 못했습니다 ({_short(e)}).") from None
    finally:
        app.Quit()
    return True


def by_hangul(src, dst):                            # PDF 만
    try:
        import win32com.client as win32
        hwp = win32.Dispatch("HWPFrame.HwpObject")
    except Exception:
        return False
    try:
        hwp.RegisterModule("FilePathCheckDLL", "FilePathCheckerModule")   # "파일 접근 허용" 창을 줄인다
        if not hwp.Open(str(src), "", "forceopen:true"):
            raise RuntimeError("열기 실패")
        hwp.SaveAs(str(dst), "PDF")
    except Exception as e:
        raise Refused(f"한글로 {src.name} 를 PDF 로 바꾸지 못했습니다 ({_short(e)}). "
                      "한글이 '파일 접근 허용' 을 물으면 '모두 허용' 을 누르고 다시 해 주세요.") from None
    finally:
        try:
            hwp.Quit()
        except Exception:
            pass
    return True


def _short(e):
    return " ".join(str(e).split())[:160]


OFFICE = {".docx": ("워드", by_word, 17), ".doc": ("워드", by_word, 17), ".rtf": ("워드", by_word, 17),
          ".xlsx": ("엑셀", by_excel, "pdf"), ".xls": ("엑셀", by_excel, "pdf"), ".xlsm": ("엑셀", by_excel, "pdf"),
          ".pptx": ("파워포인트", by_powerpoint, 32), ".ppt": ("파워포인트", by_powerpoint, 32)}


def to_pdf(src, dst):
    ext = src.suffix.lower()
    if ext in HWP:
        check_locked(src)
        if by_hangul(src, dst):
            return "한글로 저장"
        raise Refused(f"이 PC 에는 한글 프로그램이 없어 {src.name} 를 PDF 로 바꿀 수 없습니다. "
                      "한글이 있는 PC 에서 열어 '파일 → PDF로 저장하기' 를 해 주세요.")
    if ext not in OFFICE:
        raise Refused(f"{src.name} 는 PDF 로 바꿀 수 없는 형식입니다.")
    name, fn, fmt = OFFICE[ext]
    check_locked(src)
    if fn(src, dst, fmt):
        return f"{name}로 저장"
    if ext in (".docx", ".doc") and by_hangul(src, dst):         # 워드가 없으면 한글로도 연다
        return "한글로 저장"
    raise Refused(f"이 PC 에는 MS {name}가 없어 {src.name} 를 PDF 로 바꿀 수 없습니다. "
                  f"{name}가 있는 PC 에서 열어 '파일 → 다른 이름으로 저장 → PDF' 로 저장해 주세요.")


OLD = {".doc": (".docx", "워드", by_word, 16), ".ppt": (".pptx", "파워포인트", by_powerpoint, 24),
       ".xls": (".xlsx", "엑셀", by_excel, 51)}


def old_to_new(src, dst):
    new, name, fn, fmt = OLD[src.suffix.lower()]
    if fn(src, dst, fmt):
        return f"{name}로 저장"
    hint = " (.xls 는 바꾸지 않아도 mc_data 로 바로 읽힌다)" if new == ".xlsx" else ""
    raise Refused(f"{src.name} 는 예전 형식이라 MS {name} 없이는 열 수 없습니다. 이 PC 에는 {name}가 없습니다. "
                  f"{name}에서 열어 '다른 이름으로 저장 → {new}' 로 저장한 파일을 주세요.{hint}")


# ---------------------------------------------------------------- 고르기

def route(src, dst):
    a, b = src.suffix.lower(), dst.suffix.lower()
    if b == ".pdf":
        return to_pdf
    if a in HWP and b == ".docx":
        return hwp_to_docx
    if a == ".docx" and b == ".hwpx":
        return docx_to_hwpx
    if a == ".hwp" and b == ".hwpx":
        return hwp_to_hwpx
    if a in OLD and b == OLD[a][0]:
        return old_to_new
    if a == ".doc" and b == ".hwpx":
        raise Refused("먼저 .doc 를 .docx 로 바꾼 뒤(mc_convert 파일.doc .docx) 다시 .hwpx 로 바꾼다.")
    if a == ".hwpx" and b == ".hwp":
        raise Refused(".hwpx 를 .hwp 로 바꾸는 것은 office-hwp 스킬의 format=\"hwp\" (실험 기능)를 쓴다.")
    raise Refused(f"{a} → {b} 변환은 이 도구에 없습니다. 바꿀 수 있는 것: 한글→워드, 워드→한글(.hwpx), .hwp→.hwpx, "
                  "PDF 로 저장(워드·엑셀·파워포인트·한글), .doc/.ppt/.xls → 새 형식.")


def target(src, out):
    """출력 경로. 확장자만 주면 generated/원본이름.확장자. 폴더 없이 이름만 주면 generated/ 에 둔다."""
    out = str(out)
    if out.startswith(".") and "/" not in out and "\\" not in out:
        dst = Path("generated") / (src.stem + out)
    else:
        dst = Path(out)
        if dst.parent == Path("."):
            dst = Path("generated") / dst
    if dst.resolve() == src.resolve():
        raise Refused("원본과 같은 파일에 저장하지 않습니다. 다른 이름을 주세요.")
    dst.parent.mkdir(parents=True, exist_ok=True)
    return dst


def convert(src, out):
    src = Path(src)
    if not src.is_file():
        raise Refused(f"파일이 없습니다: {src}")
    dst = target(src, out)
    fn = route(src, dst)
    note = fn(src, dst)
    if not dst.is_file():
        raise Refused(f"{dst.name} 가 만들어지지 않았습니다.")
    if fn in (hwp_to_docx, docx_to_hwpx):
        note += "\n참고: 글꼴·크기·줄 간격 같은 모양은 기본 모양으로 바뀐다. 모양까지 똑같이 하려면 원래 프로그램에서 '다른 이름으로 저장' 한다."
    return dst, note


def main(argv=None):
    ap = argparse.ArgumentParser(prog="mc_convert", description="문서 형식 바꾸기")
    ap.add_argument("src", help="바꿀 파일")
    ap.add_argument("out", help="결과 파일 (예: generated/보고서.docx) 또는 확장자만 (.docx)")
    a = ap.parse_args(argv)
    try:
        dst, note = convert(a.src, a.out)
    except Refused as e:
        print("[안 됨]", e)
        return 2
    print(f"저장: {dst.resolve()} | {note}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
