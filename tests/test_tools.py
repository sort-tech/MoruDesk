"""config/ 의 파이썬 도구(mc_data.py, mc_doc.py, media-mcp.py)와 설치 스크립트의 라이브러리 목록 확인. CI 와 PC 에서: python -m unittest discover -s tests"""
import contextlib
import importlib.util
import io
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
import urllib.error
import warnings
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def quiet(fn, *args, **kw):
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        result = fn(*args, **kw)
    return result, out.getvalue()


class Data(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mc = load("mc_data", ROOT / "config/skills/data-analysis/mc_data.py")
        import pandas
        cls.pd = pandas

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)

    def file(self, name, text, encoding="cp949"):
        path = Path(self.dir.name) / name
        path.write_bytes(text.encode(encoding))
        return path

    def test_total_rows(self):
        yes = ["합계", "소 계", "계", "총합계", "총 합계", "서울 소계", "서울소계", "1분기 합계", "합계(천원)", "총계 (단위: 원)", "소계:", "Total", "Seoul Total"]
        no = ["서울", "부산 통계", "회계", "통계", "복합계", "시계", "계약", "합계 검토", "합계구역", None, ""]
        mask = self.mc.total_rows(self.pd.DataFrame({"구분": yes + no}))
        self.assertEqual(list(mask), [True] * len(yes) + [False] * len(no))

    def test_note_column_keeps_rows(self):
        df = self.pd.DataFrame({"지역": ["서울", "합계"], "비고": ["부가세 포함 합계", None], "금액": [1, 1]})
        self.assertEqual(list(self.mc.total_rows(df)), [False, True])

    def test_drop_total_rows_names_them(self):
        df = self.pd.DataFrame({"구분": ["서울", "서울 소계", "합계"], "금액": [5, 5, 5]})
        left, said = quiet(self.mc.drop_total_rows, df)
        self.assertEqual(left["금액"].sum(), 5)
        self.assertIn("서울 소계, 합계", said)

    def test_check_total(self):
        cases = [
            (1000, 1000, True), (1000, 1001, False), (12.5, 12.8, False), (3.2, 3.6, False), (12, 12.3, False),
            (0.3, 0.1 + 0.2, True), (12.3, 12.3456, True), (1234567, 1234566.7, True), (float("nan"), 1, False),
            (1_000_000_000_000, 1_000_000_000_500, False),
        ]
        for expected, actual, same in cases:
            with self.subTest(expected=expected, actual=actual):
                self.assertEqual(quiet(self.mc.check_total, "x", expected, actual)[0], same)
        self.assertIn("원본 12.5 / 결과 12.8", quiet(self.mc.check_total, "x", 12.5, 12.8)[1])
        self.assertTrue(quiet(self.mc.check_total, "x", 12, 12.3, tolerance=0.5)[0])

    def test_html_named_xls(self):
        html = ('<html><body><table><tr><td>매출 현황</td></tr></table><table><tr><th>코드</th><th>지역</th><th>금액</th></tr>'
                "<tr><td>00123</td><td>서울</td><td>1,200</td></tr><tr><td>00124</td><td>부산</td><td>(300)</td></tr></table></body></html>")
        path = self.file("erp.xls", html)
        df, _ = quiet(self.mc.read, path)
        self.assertEqual(list(df.columns), ["코드", "지역", "금액"])
        self.assertEqual(list(df["코드"]), ["00123", "00124"])
        self.assertEqual(df["금액"].sum(), 900)
        self.assertEqual(list(quiet(self.mc.read, path, usecols=["지역"], nrows=1)[0]["지역"]), ["서울"])
        self.assertEqual(list(quiet(self.mc.read, path, sheet=None)[0]), ["표1"])
        self.assertIn("서울", quiet(self.mc.preview, path)[1])

    def test_text_named_xls(self):
        df, _ = quiet(self.mc.read, self.file("tab.xls", "지역\t금액\n서울\t1200\n부산\t300\n"))
        self.assertEqual(df["금액"].sum(), 1500)
        sheets, _ = quiet(self.mc.read, self.file("tab2.xls", "지역\t금액\n서울\t1200\n"), sheet=None)
        self.assertEqual(list(sheets), ["Sheet1"])

    def test_read_makes_money_numbers_and_keeps_codes(self):
        path = self.file("a.csv", '코드,금액,비고,지역번호,건수\n00123,"1,200","1,2",02,3\n00124,"(300)","3,4",031,\n01010,△50,,02,5\n')
        df, _ = quiet(self.mc.read, path)
        self.assertEqual(list(df["코드"]), ["00123", "00124", "01010"])
        self.assertEqual(list(df["금액"]), [1200, -300, -50])
        self.assertEqual(list(df["비고"])[:2], ["1,2", "3,4"])
        self.assertEqual(list(df["지역번호"]), ["02", "031", "02"])
        self.assertEqual(df["건수"].sum(), 8)

    def test_script_is_told_about_other_sheets(self):
        # 단가가 둘째 시트에 있는 파일을 첫 시트만 읽고 "단가 열이 없다"고 답한 일이 있다
        with tempfile.TemporaryDirectory() as d:
            two, one = Path(d, "주문.xlsx"), Path(d, "하나.xlsx")
            with self.pd.ExcelWriter(two) as w:
                self.pd.DataFrame({"품목코드": ["A"], "수량": [2]}).to_excel(w, sheet_name="주문", index=False)
                self.pd.DataFrame({"품목코드": ["A"], "단가": [100]}).to_excel(w, sheet_name="품목표", index=False)
            self.pd.DataFrame({"수량": [2]}).to_excel(one, index=False)

            def run(code):
                return subprocess.run([sys.executable, "-c", "import mc_data as mc\n" + code], capture_output=True, text=True,
                                      encoding="utf-8", env={**os.environ, "PYTHONUTF8": "1",
                                      "PYTHONPATH": str(ROOT / "config/skills/data-analysis")}).stdout
            first = run(f"mc.read({str(two)!r})")
            self.assertIn("'품목표' (열: 품목코드, 단가)", first)
            self.assertIn("지금 읽은 것은 '주문'", first)
            self.assertIn("'주문' (열: 품목코드, 수량)", run(f"mc.read({str(two)!r}, sheet='품목표')"))
            self.assertEqual(run(f"mc.read({str(two)!r}, sheet=None)"), "")
            self.assertEqual(run(f"mc.read({str(one)!r})"), "")

    def test_chart_of_text_values_is_refused(self):
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        for draw in (lambda ax: ax.bar(["서울", "부산"], ["551,00040,000", "323,000"]), lambda ax: ax.barh(["서울", "부산"], ["551", "323"])):
            fig, ax = plt.subplots()
            draw(ax)
            with self.assertRaisesRegex(ValueError, "글자입니다"):
                self.mc.save_chart(fig, Path(self.dir.name) / "x.png")
        fig, ax = plt.subplots(figsize=(6, 3))
        ax.plot([f"2026-{m:02}" for m in range(1, 13)], [m * 1_000_000 for m in range(12)])
        path, _ = quiet(self.mc.save_chart, fig, Path(self.dir.name) / "y.png")
        self.assertTrue(path.is_file())
        self.assertEqual(ax.get_xticklabels()[0].get_rotation(), 45)   # 겹치던 달 이름은 기울인다
        self.assertEqual(ax.yaxis.get_major_formatter()(12_000_000), "12,000,000")

    def test_chart_of_rows_not_added_up_is_refused(self):
        # 월별 매출을 물었는데 첫 숫자 열(수량)을 200행 그대로 꺾은선으로 그린 일이 있다
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        days = list(self.pd.to_datetime([f"2026-01-{d:02}" for d in range(1, 11)] * 2))
        for draw in (lambda ax: ax.plot(sorted(days), range(20)), lambda ax: ax.bar(["서울", "부산", "서울"], [1, 2, 3]),
                     lambda ax: ax.barh(["서울", "부산", "서울"], [1, 2, 3])):
            fig, ax = plt.subplots()
            draw(ax)
            with self.assertRaisesRegex(ValueError, "합치지 않은 원본 행"):
                self.mc.save_chart(fig, Path(self.dir.name) / "x.png")
        for draw in (lambda ax: [ax.bar(["서울", "부산"], [1, 2]), ax.bar(["서울", "부산"], [3, 4], bottom=[1, 2])],
                     lambda ax: [ax.plot(days[:10], range(10)), ax.plot(days[:10], range(10)), ax.axvline(days[3])],
                     lambda ax: ax.plot(days, range(20), "o", linestyle="None"), lambda ax: ax.hist([1, 1, 2, 3, 3, 3]),
                     lambda ax: ax.pie([1, 2, 3])):
            fig, ax = plt.subplots()
            draw(ax)
            quiet(self.mc.save_chart, fig, Path(self.dir.name) / "y.png")
        plt.close("all")

    def test_show_keeps_the_numbers_readable(self):
        df = self.pd.DataFrame({"코드": ["00123", "00124"], "연도": [2026, 2026], "금액": [17556000, -300], "비율": [12.5, None]})
        _, said = quiet(self.mc.show, df)
        self.assertEqual(said.splitlines(), ["| 코드 | 연도 | 금액 | 비율 |", "|---|---|---|---|", "| 00123 | 2026 | 17,556,000 | 12.5 |", "| 00124 | 2026 | -300 |  |"])

    def test_save_prints_what_it_saved_once(self):
        df = self.pd.DataFrame({"코드": ["00123"], "금액": [2697000]})
        _, said = quiet(self.mc.save, df, Path(self.dir.name) / "a.xlsx")
        self.assertIn("| 00123 | 2,697,000 |", said)
        _, said = quiet(self.mc.save, df, Path(self.dir.name) / "a.csv")
        self.assertNotIn("00123", said)   # 방금 출력한 표는 또 출력하지 않는다
        _, said = quiet(self.mc.save, self.pd.DataFrame({"n": range(1000)}), Path(self.dir.name) / "b.csv")
        self.assertIn("모두 1,000줄 가운데 앞 20줄", said)

    def test_save_puts_a_real_chart_in_the_workbook(self):
        from openpyxl import load_workbook
        df = self.pd.DataFrame({"지역": ["서울", "부산", "합계"], "금액": [10, 20, 30]})
        for kind in ("bar", "line", "pie"):
            path = Path(self.dir.name) / f"{kind}.xlsx"
            quiet(self.mc.save, df, path, chart=kind)
            sheet = load_workbook(path).active
            self.assertEqual([c.value for c in sheet["B"]], ["금액", 10, 20, 30])
            self.assertEqual(len(sheet._charts), 1)
            self.assertEqual(sheet._charts[0].series[0].val.numRef.f, "'Sheet1'!$B$2:$B$3")   # 합계 행은 빠진다
        _, said = quiet(self.mc.save, self.pd.DataFrame({"a": ["x"]}), Path(self.dir.name) / "n.xlsx", chart="bar")
        self.assertIn("차트를 넣지 못했습니다", said)

    def test_duckdb_folder_with_an_apostrophe(self):
        folder = Path(self.dir.name) / "O'Brien 홍"
        (folder / "duckdb_extensions").mkdir(parents=True)
        connection = mock.MagicMock()
        with mock.patch.dict(sys.modules, {"duckdb": mock.MagicMock(connect=lambda path: connection)}), mock.patch.object(self.mc, "_runtime_dir", return_value=folder):
            self.mc.duckdb_connect()
        self.assertIn("O''Brien 홍/duckdb_extensions'", connection.execute.call_args_list[0].args[0])

    def test_real_xlsx_and_broken_file(self):
        path = Path(self.dir.name) / "a.xlsx"
        self.pd.DataFrame({"지역": ["서울"], "금액": [7]}).to_excel(path, index=False)
        self.assertEqual(self.mc.read(path)["금액"].sum(), 7)
        broken = Path(self.dir.name) / "b.xls"
        broken.write_bytes(b"\x01\x02\x00\x03" * 50)
        with self.assertRaises(Exception):
            quiet(self.mc.read, broken)


class Compare(unittest.TestCase):
    OLD = ["제1조(목적) 이 규정은 사용료를 정한다.", "제2조(사용료) 야적장 사용료는 월 1,250원으로 한다.", "제3조(비밀) 비밀을 지킨다.", "제4조(시행) 바로 시행한다."]
    NEW = ["제1조(목적) 이 규정은  사용료를 정한다.", "제2조(사용료) 야적장 사용료는 월 1,380원으로 한다.", "제4조(시행) 바로 시행한다.", "제5조(납부) 전자 납부를 할 수 있다."]

    @classmethod
    def setUpClass(cls):
        cls.mc = load("mc_compare", ROOT / "config/skills/data-analysis/mc_compare.py")
        load("mc_data", ROOT / "config/skills/data-analysis/mc_data.py")

    def test_finds_every_change(self):
        rows, spaces = self.mc.compare(self.OLD, self.NEW)
        self.assertEqual([r[0] for r in rows], ["변경", "삭제", "추가"])
        self.assertEqual(spaces, 1)
        self.assertEqual(self.mc.mark(*rows[0][1:])[1], "제2조(사용료) 야적장 사용료는 월 **1,380원으로** 한다.")

    def test_old_and_new_by_file_name(self):
        for a, b in (("규정_2025.hwpx", "규정_2026.hwpx"), ("규정(구).docx", "규정(신).docx"), ("안_개정전.pdf", "안_개정후.pdf"), ("보고서.docx", "보고서_최종.docx")):
            self.assertEqual(self.mc.order(a, b)[:2], (a, b))
            self.assertEqual(self.mc.order(b, a)[:2], (a, b))
        self.assertEqual(self.mc.order("신규계약.docx", "구매계약.docx"), ("신규계약.docx", "구매계약.docx", "준 차례"))

    def test_pdf_lines_cut_at_the_page_width(self):
        text = ["2. 사용 신청 기준: 신청일부터 11일 안에 처리하고 결과를 서면으로 알린", "다.", "- 1 -", "제3조(비밀) 비밀을 지킨다."]
        self.assertEqual(self.mc._join(text), [text[0] + " 다.", text[3]])

    def test_documents_and_saved_tables(self):
        from docx import Document
        from hwpx import HwpxDocument
        with tempfile.TemporaryDirectory() as d:
            old, new = Path(d, "규정_2025.docx"), Path(d, "규정_2026.hwpx")
            doc = Document()
            for line in self.OLD:
                doc.add_paragraph(line)
            t = doc.add_table(1, 2)
            t.cell(0, 0).text, t.cell(0, 1).text = "창고", "1,800"
            doc.save(old)
            doc = HwpxDocument.new()
            for line in self.NEW:
                doc.add_paragraph(line)
            t = doc.add_table(1, 2)
            t.cell(0, 0).text, t.cell(0, 1).text = "창고", "1,950"
            doc.save(str(new))
            for ext in ("docx", "xlsx", "hwpx"):
                out = Path(d, "generated", "대조표." + ext)
                _, said = quiet(self.mc.main, [f'"{new}"', str(old), "--save", str(out)])
                self.assertIn("바뀐 곳: 모두 4곳 (변경 2, 삭제 1, 추가 1)", said)
                self.assertIn("창고 \\| **1,800** | 창고 \\| **1,950**", said)
                self.assertTrue(any("1,380원으로 한다." in line for line in self.mc.lines_of(out)), ext)


class Convert(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mc = load("mc_convert", ROOT / "config/skills/data-analysis/mc_convert.py")

    def hangul(self, folder):
        """제목, 문단, 칸을 합친 표가 있는 .hwp (한글 2014 이후가 여는 형식)"""
        from hwpx import HwpxDocument
        doc = HwpxDocument.new()
        doc.add_paragraph("특근 확인서")
        t = doc.add_table(3, 3)
        for r, row in enumerate([["성명", "일자", "시간"], ["홍길동", "12-12", "4시간"], ["김철수", "12-13", "6시간"]]):
            for c, v in enumerate(row):
                t.cell(r, c).text = v
        t.merge_cells(1, 1, 2, 1)
        doc.add_paragraph("표 다음 문단")
        path = Path(folder, "확인서.hwp")
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")        # .hwp 저장은 실험 기능이라는 알림
            doc.save(str(path), format="hwp")
        return path

    @staticmethod
    def grid(path):
        from hwpx import HwpxDocument
        doc = HwpxDocument.open(str(path))
        return doc.text.plain(), [[(g.anchor, g.span) for g in t.iter_grid() if g.is_anchor] for p in doc.paragraphs for t in p.tables]

    def test_hangul_to_word_and_back_keeps_text_order_and_merged_cells(self):
        from docx import Document
        with tempfile.TemporaryDirectory() as d, contextlib.chdir(d):
            src = self.hangul(d)
            (docx, note), _ = quiet(self.mc.convert, src, ".docx")
            self.assertEqual(docx, Path("generated/확인서.docx"))
            self.assertIn("표 1", note)
            body = Document(str(docx))
            self.assertEqual([p.text for p in body.paragraphs if p.text], ["특근 확인서", "표 다음 문단"])
            self.assertIs(body.tables[0].cell(1, 1)._tc, body.tables[0].cell(2, 1)._tc)
            (back, _), _ = quiet(self.mc.convert, docx, "generated/다시.hwpx")
            text, tables = self.grid(back)
            self.assertLess(text.index("특근 확인서"), text.index("홍길동"))
            self.assertLess(text.index("홍길동"), text.index("표 다음 문단"))
            self.assertEqual(tables, self.grid(src)[1])
            (hwpx, note), _ = quiet(self.mc.convert, src, ".hwpx")
            self.assertEqual(self.grid(hwpx), self.grid(src))

    def test_locked_documents_are_refused_with_what_to_do(self):
        import struct
        with tempfile.TemporaryDirectory() as d, contextlib.chdir(d):
            data = bytearray(self.hangul(d).read_bytes())
            at = data.find(b"HWP Document File") + 36
            for name, bit, words in (("배포용", 2, "배포용"), ("암호", 1, "암호"), ("보안", 4, "DRM")):
                locked = bytearray(data)
                struct.pack_into("<I", locked, at, struct.unpack_from("<I", locked, at)[0] | 1 << bit)
                Path(d, name + ".hwp").write_bytes(locked)
                with self.assertRaises(self.mc.Refused) as e:
                    self.mc.convert(Path(d, name + ".hwp"), ".docx")
                self.assertIn(words, str(e.exception))
            Path(d, "암호.docx").write_bytes(self.mc.OLE + bytes(600))
            with self.assertRaisesRegex(self.mc.Refused, "암호"):
                self.mc.convert(Path(d, "암호.docx"), ".hwpx")

    @unittest.skipIf(sys.platform == "win32", "윈도우에서는 MS 오피스·한글이 있으면 실제로 바꾼다")
    def test_without_office_or_hangul_it_says_how_to_save_it(self):
        with tempfile.TemporaryDirectory() as d, contextlib.chdir(d):
            src = self.hangul(d)
            Path(d, "예전.doc").write_bytes(self.mc.OLE + bytes(600))
            for path, out, words in ((src, ".pdf", "PDF로 저장하기"), (Path(d, "예전.doc"), ".docx", "다른 이름으로 저장 → .docx")):
                (code, said) = quiet(self.mc.main, [str(path), out])
                self.assertEqual(code, 2)
                self.assertTrue(said.startswith("[안 됨]"), said)
                self.assertIn(words, said)
            self.assertFalse(Path("generated/확인서.pdf").exists())

    def test_output_names(self):
        with tempfile.TemporaryDirectory() as d, contextlib.chdir(d):
            src = Path(d, "보고서.docx")
            self.assertEqual(self.mc.target(src, ".hwpx"), Path("generated/보고서.hwpx"))
            self.assertEqual(self.mc.target(src, "결과.hwpx"), Path("generated/결과.hwpx"))
            self.assertEqual(self.mc.target(src, "out/결과.hwpx"), Path("out/결과.hwpx"))
            with self.assertRaises(self.mc.Refused):
                self.mc.target(Path("generated/결과.docx").resolve(), "generated/결과.docx")
            with self.assertRaisesRegex(self.mc.Refused, "없습니다"):
                self.mc.route(Path("a.hwp"), Path("a.txt"))


class Doc(unittest.TestCase):
    """mc_doc: 내용만 주면 기본 모양이 갖춰진 워드·파워포인트가 나오고, 고칠 곳을 알려 준다"""
    @classmethod
    def setUpClass(cls):
        load("mc_data", ROOT / "config/skills/data-analysis/mc_data.py")
        cls.mc = load("mc_doc", ROOT / "config/skills/data-analysis/mc_doc.py")

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.enterContext(contextlib.chdir(folder.name))

    def ppt(self, *slides):
        from pptx import Presentation
        path, said = quiet(self.mc.ppt, "발표", "분기 실적", "운영팀", list(slides))
        return Presentation(str(path)), said

    def word(self, body, **kw):
        from docx import Document
        path, said = quiet(self.mc.word, "보고서.docx", "업무 보고", body, **kw)
        return Document(str(path)), said

    def test_word_is_a4_with_korean_fonts_everywhere(self):
        from docx.oxml.ns import qn
        doc, said = self.word("# 1. 개요\n본문")
        s = doc.sections[0]
        self.assertEqual((round(s.page_width.mm), round(s.page_height.mm)), (210, 297))
        fonts = list(doc.styles.element.iter(qn("w:rFonts")))
        self.assertTrue(fonts)
        for f in fonts:
            self.assertEqual((f.get(qn("w:eastAsia")), f.get(qn("w:ascii")), f.get(qn("w:eastAsiaTheme"))), ("맑은 고딕", "맑은 고딕", None))
        self.assertIn("PAGE", s.footer._element.xml)
        self.assertNotIn("[알림]", said)
        wide, _ = self.word("본문", landscape=True)
        self.assertGreater(wide.sections[0].page_width, wide.sections[0].page_height)

    def test_word_markdown_and_tables(self):
        import pandas as pd
        doc, said = self.word(["# 제목 1\n글에 **굵은 말**\n- 하나\n  - 하위\n1. 첫째\n\n---\n| 할 일 | 담당 |\n|---|---|\n| 조사 | 김영업 |",
                               pd.DataFrame({"지점": ["서울", "합계"], "매출": [1234567, 1234567], "연도": [2026, 2026], "비율": [1.031, 1.0]})])
        self.assertEqual([(p.style.name, p.text) for p in doc.paragraphs if p.text],
                         [("Title", "업무 보고"), ("Heading 1", "제목 1"), ("Normal", "글에 굵은 말"), ("List Bullet", "하나"),
                          ("List Bullet 2", "하위"), ("Normal", "1.\t첫째")])
        self.assertEqual([r.text for r in doc.paragraphs[2].runs if r.bold], ["굵은 말"])
        cells = [[[c.text for c in r.cells] for r in t.rows] for t in doc.tables]
        self.assertEqual(cells[0], [["할 일", "담당"], ["조사", "김영업"]])
        self.assertEqual(cells[1][1], ["서울", "1,234,567", "2026", "1.031"])
        self.assertIn("w:tblHeader", doc.tables[1].rows[0]._tr.xml)
        self.assertNotIn("[알림]", said)

    def test_word_reports_what_to_fix_but_not_what_the_user_fills_in(self):
        _, said = self.word(["항목 1", [["할 일", "담당", "비고", "서명"], ["조사", "", "", ""], ["정리", "김영업", "급함", ""]], "# 결론"])
        self.assertIn("견본 글이 남아 있습니다: '항목 1'", said)
        self.assertIn("'담당' 열에 빈 칸이 1개", said)
        self.assertIn("'결론' 아래에 내용이 없습니다", said)
        self.assertNotIn("'비고'", said)
        self.assertNotIn("'서명'", said)
        self.assertIn("문서에 내용이 없습니다", self.word("")[1])
        _, said = self.word("담당: [확인 필요]\x0c")
        self.assertIn("[확인 필요] 가 1곳", said)
        self.assertNotIn("[알림]", said)

    def test_ppt_is_16_9_and_every_layout_fits(self):
        prs, said = self.ppt({"제목": "결론", "내용": ["첫째", "둘째", ["하위"]], "노트": "할 말"}, {"구역": "다음"}, ("짧게", ["셋째"]))
        self.assertAlmostEqual(prs.slide_width / prs.slide_height, 16 / 9, places=3)
        for layout in prs.slide_layouts:
            for s in layout.placeholders:
                self.assertLessEqual(s.left + s.width, prs.slide_width, layout.name)
        body = prs.slides[1].placeholders[1].text_frame
        self.assertEqual([(p.level, p.text) for p in body.paragraphs], [(0, "첫째"), (0, "둘째"), (1, "하위")])
        self.assertEqual(len({r.font.size for p in body.paragraphs for r in p.runs}), 1)      # 첫 줄만 크기가 다르던 문제
        self.assertEqual(prs.slides[1].notes_slide.notes_text_frame.text, "할 말")
        theme = next(r.target_part.blob.decode() for r in prs.slide_master.part.rels.values() if r.reltype.endswith("/theme"))
        self.assertEqual(theme.count('<a:ea typeface="맑은 고딕"/>'), 2)
        self.assertNotIn("[알림]", said)
        self.assertEqual(prs.core_properties.author, "")

    def test_long_text_and_tables_go_on_to_more_slides(self):
        text = "지점마다 거래처 목록과 최근 여섯 달의 주문 내역을 정리하고 담당자가 매주 바뀐 점을 확인해 본사에 알린다."
        prs, said = self.ppt({"제목": "긴 글", "내용": [f"{i} {text} {text}" for i in range(9)]},
                             {"제목": "긴 표", "표": [["번호", "거래처"]] + [[i, f"거래처 {i}"] for i in range(40)]})
        titles = [s.shapes.title.text for s in prs.slides]
        self.assertIn("긴 글 (2/", " ".join(titles))
        self.assertIn("긴 표 (2/", " ".join(titles))
        body = " ".join(s.placeholders[1].text for s in prs.slides if s.shapes.title.text.startswith("긴 글"))
        self.assertTrue(all(f"{i} 지점마다" in body for i in range(9)))
        tables = [s.table for slide in prs.slides for s in slide.shapes if s.has_table]
        self.assertTrue(all(t.cell(0, 0).text == "번호" for t in tables))
        self.assertEqual([t.cell(r, 0).text for t in tables for r in range(1, len(t.rows))], [str(i) for i in range(40)])
        self.assertNotIn("[알림]", said)

    def test_charts_are_native_and_leave_out_totals_and_tiny_series(self):
        import pandas as pd
        df = pd.DataFrame({"지점": ["서울", "부산", "합계"], "매출": [1200, 800, 2000], "달성률": [1.03, 0.9, 0.97]})
        prs, said = self.ppt({"제목": "매출", "차트": df}, {"제목": "구성", "차트": {"종류": "원", "이름": ["가", "나"], "값": [70, 30]}})
        bar, pie = [s.chart for slide in prs.slides for s in slide.shapes if s.has_chart]
        self.assertEqual(list(bar.plots[0].categories), ["서울", "부산"])
        self.assertEqual([(s.name, tuple(s.values)) for s in bar.series], [("매출", (1200.0, 800.0))])
        self.assertIn("[알림] 차트에서 뺌: 달성률", said)
        colors = [pie.series[0].points[i].format.fill.fore_color.rgb for i in range(2)]
        self.assertNotEqual(*colors)

    def test_wrong_input_says_how_to_fix_it(self):
        good = {"이름": ["가", "나"], "값": {"매출": [1, 2]}}
        for slide, words in (({"내용": ["글"]}, '"제목" 이 없습니다'), ({"제목": "가", "본문글": "나"}, "쓸 수 있는 이름"),
                             ({"제목": "가", "차트": {**good, "값": {"매출": ["1,200", 2]}}}, "숫자가 아닌"),
                             ({"제목": "가", "차트": {**good, "값": {"매출": [1]}}}, "개수를 맞춘다"),
                             ({"제목": "가", "차트": good, "표": [["가"], ["나"]]}, "슬라이드를 나눈다"),
                             ({"제목": "가", "왼쪽": ["나"], "내용": ["다"]}, "함께 넣을 수 없습니다"),
                             ({"구역": "가", "표": [["가"], ["나"]]}, '"내용" 과 "노트" 만'),
                             ({"제목": "가", "차트": {"종류": "원", "이름": ["가"], "값": {"작년": [1], "올해": [2]}}}, "값 한 가지만"),
                             ({"제목": "가", "차트": [["지점", "매출"], ["서울", "1,200"]]}, "숫자 열이 없습니다"),
                             ({"제목": "가", "차트": [["서울", 1], ["부산", 2]]}, "첫 줄이 머리글"),
                             ({"제목": "가", "그림": "없음.png"}, "그림 파일이 없습니다")):
            with self.assertRaisesRegex(ValueError, words):
                self.ppt(slide)
        with self.assertRaisesRegex(ValueError, "표는 줄의 목록"):      # 표를 목록에 담지 않고 그대로 준 때
            self.word([["지점", "매출"], ["서울", "12"]])

    def test_check_finds_problems_in_decks_made_by_hand(self):
        from pptx import Presentation
        from pptx.util import Inches
        prs = Presentation()
        s = prs.slides.add_slide(prs.slide_layouts[1])
        s.shapes.title.text = "아주 긴 제목 " * 12
        s = prs.slides.add_slide(prs.slide_layouts[1])
        s.shapes.title.text = "슬라이드 제목"
        s.shapes.add_textbox(Inches(9), Inches(1), Inches(4), Inches(1)).text_frame.text = "밖으로"
        prs.save("손.pptx")
        found, _ = quiet(self.mc.check, "손.pptx")
        for words in ("1번 슬라이드: '아주 긴 제목", "2번 슬라이드: 빈 칸이", "슬라이드 밖으로", "견본 글이 남아"):
            self.assertTrue(any(words in line for line in found), (words, found))

    def test_file_names_windows_cannot_store(self):
        for name, want in (("보고서: 최종안.docx", "보고서 - 최종안.docx"), ("9:30 회의?", "9_30 회의_.docx"), ("옛.doc", "옛.docx"), ("하위/가|나.docx", "가_나.docx"),
                           ("CON.docx", "문서CON.docx"), ("", "문서.docx")):
            self.assertEqual(self.mc._out(name, ".docx").name, want)
        self.assertEqual(self.mc._out("실적: 4분기/보고서.docx", ".docx").parent.name, "실적 - 4분기")

    def test_dates_times_and_missing_values_in_cells(self):
        import datetime as dt, pandas as pd
        text = self.mc._text
        self.assertEqual([text(v) for v in (dt.time(9, 30), dt.datetime(2026, 1, 2, 13, 45), dt.date(2026, 1, 2), pd.Timestamp("2026-01-02"), pd.Period("2026-01"))],
                         ["09:30", "2026-01-02 13:45", "2026-01-02", "2026-01-02", "2026-01"])
        self.assertEqual([text(v) for v in (None, float("nan"), pd.NaT, pd.NA, float("inf"), 0.00001)], ["", "", "", "", "", "0.00001"])

    def test_grouped_tables_keep_their_names_and_month_columns_are_amounts(self):
        import pandas as pd
        df = pd.DataFrame({"지점": ["서울", "부산", "서울"], "월": ["1월", "1월", "2월"], "매출": [1000, 2000, 3000]})
        self.assertEqual(self.mc._table(df.groupby("지점")["매출"].sum()), [["지점", "매출"], ["부산", "2,000"], ["서울", "4,000"]])
        pivot = df.pivot_table(index="지점", columns="월", values="매출", fill_value=0)
        self.assertEqual(self.mc._table(pivot), [["지점", "1월", "2월"], ["부산", "2,000", "0"], ["서울", "1,000", "3,000"]])
        self.assertEqual(self.mc._sides(self.mc._table(pivot)), ["left", "right", "right"])
        self.assertEqual(self.mc._chart_data(pivot), ("bar", ["부산", "서울"], {"1월": [2000.0, 1000.0], "2월": [0.0, 3000.0]}))
        rows = self.mc._table(df[df["매출"] > 1000])                              # 골라낸 줄의 번호는 열이 아니다
        self.assertEqual(rows[0], ["지점", "월", "매출"])
        for head, value, want in (("기준월", 202601, "202601"), ("월", 12, "12"), ("월", 12000, "12,000"), ("전월", 2000, "2,000"),
                                  ("2024년", 1500, "1,500"), ("연도", 2026, "2026"), ("입사일", 20260102, "20260102"), ("paid", 1500, "1,500"), ("ID", 1500, "1500"),
                                  ("전년도", 2000, "2,000"), ("금년도", 1500, "1,500"), ("2026년도", 1500, "1,500"), ("회계연도", 2026, "2026"), ("연도", 15000, "15,000"),
                                  ("구매일", 20260102, "20260102"), ("매월", 2000, "2,000")):
            self.assertEqual(self.mc._table([[head], [value]])[1][0], want, head)

    def test_index_names_that_are_missing_or_taken(self):
        import pandas as pd
        two = pd.MultiIndex.from_tuples([("수도권", "강남"), ("수도권", "서초")])
        self.assertEqual(self.mc._table(pd.DataFrame({"매출": [1, 2]}, index=two))[:2], [["구분", "구분 2", "매출"], ["수도권", "강남", "1"]])
        self.assertEqual(self.mc._table(pd.DataFrame({"구분": ["가"], "매출": [1]}, index=["서울"])), [["구분 1", "구분", "매출"], ["서울", "가", "1"]])
        taken = pd.DataFrame({"지점": ["다름"], "매출": [1]}, index=pd.MultiIndex.from_tuples([("영남", "부산")], names=["지역", "지점"]))
        self.assertEqual(self.mc._table(taken), [["지역", "지점 2", "지점", "매출"], ["영남", "부산", "다름", "1"]])
        df = pd.DataFrame({"지역": ["수도권", "수도권"], "지점": ["강남", "서초"], "매출": [1, 2]})
        self.assertEqual(self.mc._chart_data(df.groupby(["지역", "지점"])["매출"].sum())[1], ["수도권 강남", "수도권 서초"])
        self.assertEqual(self.mc._chart_data(pd.DataFrame({"분기": [1, 2], "매출": [10, 20]}))[1:], (["1", "2"], {"매출": [10.0, 20.0]}))

    def test_a_chart_keeps_amounts_whatever_their_period(self):
        import pandas as pd
        def chart(columns):
            self.mc._said.clear()
            return self.mc._chart_data(pd.DataFrame(columns))[1:], " ".join(self.mc._said)
        shops = {"지점": ["서울", "부산"]}
        for heads in (("1분기", "2분기"), ("1주차", "2주차"), ("전분기", "당분기"), ("전년도", "금년도"), ("2025년도", "2026년도"), ("분기", "매출")):
            (names, values), said = chart({**shops, heads[0]: [1200, 1300], heads[1]: [1500, 1600]})
            self.assertEqual((names, values), (["서울", "부산"], {heads[0]: [1200.0, 1300.0], heads[1]: [1500.0, 1600.0]}))
            self.assertEqual(said, "")
        # 순위·번호가 앞에 있어도 이름은 지점이다
        self.assertEqual(chart({"순위": [1, 2], **shops, "매출": [20, 10]}), ((["서울", "부산"], {"매출": [20.0, 10.0]}), ""))
        self.assertEqual(chart({"순위": [1, 2], "매출": [20, 10]})[0][0], ["1", "2"])
        self.assertEqual(chart({"이름": ["가", "가"], "번호": [1, 2], "매출": [20, 10]})[0][0], ["가 1", "가 2"])
        self.assertEqual(chart({"연도": [2025, 2025], "분기": [1, 2], "매출": [20, 10]}), ((["2025 1", "2025 2"], {"매출": [20.0, 10.0]}), ""))
        # 뺀 열은 알린다
        (_, values), said = chart({**shops, "분기": [1, 2], "매출": [20, 10]})
        self.assertEqual(list(values), ["매출"])
        self.assertIn("차트에서 뺌: 분기", said)

    def test_total_rows(self):
        for row in (["합계", "1"], ["월별 합계", ""], ["", "합계"], ["소계", ""], ["부서 계", ""], ["총 합계 (원)", ""], ["Total", ""]):
            self.assertTrue(self.mc._total(row), row)
        for row in (["회계", "1"], ["통계", "설계"], ["시스템 설계", ""], ["서울", "120"], ["계약", ""]):
            self.assertFalse(self.mc._total(row), row)
        _, said = self.word([[["순위", "지점", "매출"], [1, "강남", 10], [2, "판교", 20], ["", "합계", 30]],
                             [["부서", "비목", "1월"], ["영업", "인건비", 1], ["", "운영비", 2], ["월별 합계", "", 3]]])
        self.assertNotIn("[알림]", said)

    def test_every_request_mark_is_counted(self):
        _, said = self.word(["시행일 [확인 필요: 날짜], 담당 [확인 필요]", [["가", "나"], ["1", "[확인 필요: 금액]"]]])
        self.assertIn("[확인 필요] 가 3곳", said)

    def test_words_are_not_cut_in_narrow_columns(self):
        months = [f"{i}월" for i in range(1, 13)]
        rows = [["부서", "비목", *months, "합계"]] + [["경영지원팀", "인건비", *[21800 + i for i in range(12)], 346280]] * 5 + [["월별 합계", "", *[121800] * 12, 1346280]]
        doc, said = self.word([rows], landscape=True)
        self.assertNotIn("[알림]", said)
        table = doc.tables[0]
        size = table.cell(1, 0).paragraphs[0].runs[0].font.size.pt
        for c, column in enumerate(table.columns):
            for r in range(len(table.rows)):
                for word in table.cell(r, c).text.split():
                    self.assertLessEqual(self.mc._width(word, size) + 10.8, column.width.pt, word)
        _, said = self.word([rows])
        self.assertIn("landscape=True", said)
        self.assertNotIn("고칠 것 없음", said)                                     # 알림을 찍고 바로 끝났다고 하지 않는다
        self.assertIn("고칠 것 없음", self.word("본문")[1])

    def test_a_long_address_does_not_squeeze_the_other_columns(self):
        doc, said = self.word([[["번호", "자료 이름", "주소", "담당"], [1, "사용 설명서", "https://example.com/" + "a" * 90, "김영업"]]])
        self.assertNotIn("[알림]", said)
        cell = doc.tables[0].cell(0, 0)
        self.assertEqual(cell.paragraphs[0].runs[0].font.size.pt, 10)
        self.assertGreaterEqual(cell.width.pt, 30.8)

    def test_three_levels_of_lists(self):
        from docx.shared import Mm
        doc, _ = self.word("- 하나\n  - 둘\n    - 셋\n\n본문\n  1. 표지\n    가. 색\n  2. 조사")
        self.assertEqual([p.style.name for p in doc.paragraphs[1:4]], ["List Bullet", "List Bullet 2", "List Bullet 3"])
        self.assertEqual([round(p.paragraph_format.left_indent.mm) for p in doc.paragraphs[5:8]], [7, 13, 7])
        doc, _ = self.word("제3조(취득) ① 신청서를 낸다.\n② 결재한다.\n# 절차\n① 접수\n② 검토\n  - 가. 서류")
        body = doc.paragraphs[1:]
        self.assertEqual([p.paragraph_format.left_indent and round(p.paragraph_format.left_indent.mm) for p in body], [None, None, None, 7, 7, 13])
        self.assertEqual(body[-1].text, "가.\t서류")

    def test_two_columns_and_text_beside_a_chart_also_go_on(self):
        text = "시범 운영의 목적은 출퇴근 부담을 줄이고 집중 업무 시간을 늘리는 데 있었다고 부서마다 답하였다."
        items = [f"{i} {text}" for i in range(12)]
        prs, said = self.ppt({"제목": "두 단", "왼쪽": ["**지금**", *items], "오른쪽": ["짧게"]}, {"제목": "차트", "차트": {"이름": ["가"], "값": [1]}, "내용": items},
                             {"제목": "표", "표": [["가"], ["1"]], "내용": items})
        self.assertNotIn("[알림]", said)
        for title in ("두 단", "차트", "표"):
            body = " ".join(s.text_frame.text for slide in prs.slides if slide.shapes.title.text.startswith(title + " (") for s in slide.shapes if s.has_text_frame)
            self.assertTrue(all(f"{i} 시범" in body for i in range(12)), title)
            if title == "두 단":                                                 # 소제목은 다음 장에도 따라간다
                self.assertGreater(body.count("지금"), 1)

    def test_overlapping_text_is_reported(self):
        from pptx.util import Inches
        prs = self.mc.new_ppt()
        s = prs.slides.add_slide(prs.slide_layouts[1])
        s.shapes.title.text, body = "제목", s.placeholders[1]
        body.text_frame.text = "첫 줄\n둘째 줄\n셋째 줄"
        body.left, body.width, body.height = Inches(1), Inches(5), Inches(4)      # top 을 주지 않으면 0 이 된다
        prs.save("겹침.pptx")
        found, said = quiet(self.mc.check, "겹침.pptx")
        self.assertIn("겹칩니다", said)
        body.top = Inches(1.6)
        prs.save("겹침.pptx")
        found, said = quiet(self.mc.check, "겹침.pptx")
        self.assertEqual((found, "고칠 것 없음" in said), ([], True))

    def test_tables_made_by_hand_are_measured_and_labels_on_charts_are_fine(self):
        from pptx.util import Inches, Pt
        prs = self.mc.new_ppt()
        s = prs.slides.add_slide(prs.slide_layouts[5])
        s.shapes.title.text = "표"
        table = s.shapes.add_table(25, 2, Inches(0.6), Inches(1.6), Inches(12), Inches(5)).table      # 18pt 25줄은 5인치에 들어가지 않는다
        for row in table.rows:
            row.cells[0].text, row.cells[1].text = "가", "나"
        prs.save("표.pptx")
        self.assertIn("슬라이드 밖으로", quiet(self.mc.check, "표.pptx")[1])
        deck, _ = self.ppt({"제목": "차트", "차트": {"이름": ["가"], "값": [1]}})
        box = deck.slides[1].shapes.add_textbox(Inches(9), Inches(1.7), Inches(2), Inches(0.4))
        box.text_frame.text = "단위: 원"
        deck.save("차트.pptx")
        self.assertIn("고칠 것 없음", quiet(self.mc.check, "차트.pptx")[1])

    def test_ordinary_sentences_are_not_taken_for_sample_text(self):
        for text in ("비밀번호를 입력하세요.", "검색창에 내용을 입력하고 확인을 누릅니다."):
            self.assertNotIn("[알림]", self.word(text)[1])
        for text in ("제목을 입력하세요", "클릭하여 제목 추가", "텍스트를 입력하십시오."):
            self.assertIn("견본 글", self.word(text)[1])

    def test_awkward_text_does_not_stop_it(self):
        prs, _ = self.ppt({"제목": "가\x0b나 " + "긴 제목 " * 60, "내용": ["하나", None, 3]}, {"제목": "차트", "차트": [["지점", "매출"], ["서울", 1]]},
                          {"제목": "차트", "차트": {"종류": "막대그래프", "이름": ["가"], "값": [1]}})
        self.assertEqual(prs.slides[1].placeholders[1].text_frame.text, "하나\n3")
        self.assertEqual(len([s for slide in prs.slides for s in slide.shapes if s.has_chart]), 2)
        path, _ = quiet(self.mc.ppt, "표지없이", None, None, [("제목", ["가"])])
        self.assertTrue(path.is_file())
        doc, _ = self.word([None, "`코드` 와 [누리집](https://example.com)", 5])
        self.assertEqual([p.text for p in doc.paragraphs[1:]], ["코드 와 누리집 (https://example.com)", "5"])

    def test_skill_examples_run_without_notices(self):
        for skill in ("office-docx", "office-pptx"):
            text = (ROOT / f"config/skills/{skill}/SKILL.md").read_text(encoding="utf-8")
            code = next(c for c in re.findall(r"```python\n(.*?)```", text, re.S) if "import mc_doc" in c)
            _, said = quiet(exec, code, {})
            self.assertIn("저장: ", said)
            self.assertNotIn("[알림]", said)


class Media(unittest.TestCase):
    def setUp(self):
        self.media = load("media_mcp", ROOT / "config/mcp/media-mcp.py")

    def test_asks_again_after_a_failure(self):
        reply = {"data": [{"model_name": "flux1-schnell", "model_info": {"mode": "image_generation"}}]}
        with mock.patch.object(self.media, "gateway", side_effect=[RuntimeError("연결 안 됨"), {"data": []}, reply]) as gateway:
            with self.assertRaisesRegex(RuntimeError, "목록을 읽지 못해.*연결 안 됨"):
                self.media.model(None, "이미지")
            with self.assertRaisesRegex(RuntimeError, "정해지지 않았습니다"):
                self.media.model(None, "이미지")
            self.assertEqual(self.media.model(None, "이미지"), "flux1-schnell")
            self.assertEqual(self.media.model(None, "이미지"), "flux1-schnell")
            self.assertEqual(gateway.call_count, 3)

    def test_download_goes_direct_first(self):
        res = mock.MagicMock()
        res.__enter__.return_value.read.return_value = b"png"
        with mock.patch.object(self.media.DIRECT, "open", return_value=res), mock.patch("urllib.request.urlopen") as proxied:
            self.assertEqual(self.media.download("http://10.0.0.1/a.png"), b"png")
            proxied.assert_not_called()
        with mock.patch.object(self.media.DIRECT, "open", side_effect=urllib.error.URLError("x")), mock.patch("urllib.request.urlopen", return_value=res):
            self.assertEqual(self.media.download("http://example.com/a.png"), b"png")


    def test_read_image_notes_stay_out_of_the_user_folder(self):
        """read_image 가 읽은 글(.md)은 사용자 폴더가 아니라 앱 임시 폴더(opencode)에 남는다."""
        with tempfile.TemporaryDirectory() as tmp, mock.patch("tempfile.gettempdir", return_value=tmp):
            scripts = Path(tmp, "opencode", "work", "ses_1")
            scripts.mkdir(parents=True)
            page = scripts / "스캔_1쪽.png"
            self.assertEqual(self.media.notes_file(page), scripts / "스캔_1쪽.md")
            with tempfile.TemporaryDirectory() as user:
                a, b = Path(user, "사진.png"), Path(user, "다른", "사진.png")
                na, nb = self.media.notes_file(a), self.media.notes_file(b)
                self.assertEqual(na.parent, Path(tmp, "opencode", "read"))
                self.assertTrue(na.name.startswith("사진-") and na.suffix == ".md")
                self.assertNotEqual(na, nb)

    def test_image_tool_refuses_data_charts(self):
        refused = [
            "Line chart showing monthly sales from 매출.csv, months on x-axis", "bar graph of revenue by region", "월별 매출 추이 그래프",
            "거래처별 원형 차트를 그려줘", "A clean histogram", "sales.xlsx 를 보기 좋은 그림으로",
        ]
        fine = ["a cat on a sofa", "회사 로고, 파란색", "graphic design poster", "office worker pointing at a whiteboard", "선 그림 고양이", "plot twist movie poster"]
        with mock.patch.object(self.media, "gateway", return_value={"data": [{"b64_json": "aGk="}]}), mock.patch.object(self.media, "IMAGE_MODEL", "flux"), tempfile.TemporaryDirectory() as folder:
            for prompt in refused:
                with self.subTest(prompt), self.assertRaisesRegex(RuntimeError, "mc-python"):
                    self.media.call("generate_image", {"prompt": prompt, "output_dir": folder})
            for prompt in fine:
                with self.subTest(prompt):
                    self.assertIn("저장했습니다", self.media.call("generate_image", {"prompt": prompt, "output_dir": folder}))
            poster = {"prompt": "a manager next to a wall with a bar chart", "output_dir": folder}
            self.assertIn("저장했습니다", self.media.call("generate_image", {**poster, "decorative_chart": True}))
            with self.assertRaises(RuntimeError):
                self.media.call("generate_image", {"prompt": "chart from a.csv", "output_dir": folder, "decorative_chart": True})


class Startup(unittest.TestCase):
    """runtime/sitecustomize.py: mc-python 이 켜질 때 하는 일. 새 파이썬을 띄워 본다."""

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.home = Path(self.dir.name)
        (self.home / "site").mkdir()
        (self.home / "fonts").mkdir()
        shutil.copy(ROOT / "runtime/sitecustomize.py", self.home / "site")
        skills = self.home / "config/opencode/skills/data-analysis"
        skills.mkdir(parents=True)
        shutil.copy(ROOT / "config/skills/data-analysis/mc_data.py", skills)

    def run_script(self, code, script=None, **env):
        script = script or self.home / "s.py"
        script.parent.mkdir(parents=True, exist_ok=True)
        script.write_text(code, encoding="utf-8")
        settings = {"PYTHONPATH": str(self.home / "site"), "XDG_CONFIG_HOME": str(self.home / "config"), "MULTICODE_FONTS": str(self.home / "fonts"),
                    "PYTHONUTF8": "1", "MPLBACKEND": "Agg", "MPLCONFIGDIR": str(self.home / "mpl"), "PYTHONDONTWRITEBYTECODE": "1"}
        done = subprocess.run([sys.executable, str(script)], cwd=self.home, env={**os.environ, **settings, **env}, capture_output=True, text=True, encoding="utf-8")
        self.assertEqual(done.returncode, 0, done.stderr)
        return done.stdout, done.stderr

    def test_scripts_folder_is_hidden_and_results_stay_in_generated(self):
        """지침대로 .morudesk/분석.py 를 작업 폴더에서 실행하면 .morudesk 는 숨김이 되고 결과는 generated/ 에 생긴다."""
        code = (
            "import os, sys, sitecustomize, mc_data as mc, pandas as pd\n"
            "print([str(p) for p in sitecustomize._work_folders(os.getcwd(), sys.argv[0])])\n"
            "mc.save(pd.DataFrame({'a': [1]}), '결과.xlsx')\n"
        )
        out, _ = self.run_script(code, script=self.home / ".morudesk" / "분석.py")
        self.assertIn(repr([str(self.home.resolve() / ".morudesk")]), out)
        self.assertTrue((self.home / "generated" / "결과.xlsx").exists())
        self.assertFalse((self.home / ".morudesk" / "generated").exists())
        if os.name == "nt":
            import ctypes
            self.assertTrue(ctypes.windll.kernel32.GetFileAttributesW(str(self.home / ".morudesk")) & 0x2)

    def test_other_scripts_hide_nothing(self):
        out, _ = self.run_script("import os, sys, sitecustomize\nprint([p.exists() for p in sitecustomize._work_folders(os.getcwd(), sys.argv[0])])")
        self.assertIn("[False]", out)

    def test_plain_pandas_is_told_about_totals_and_text_numbers(self):
        (self.home / "매출.csv").write_bytes('지역,금액\n서울,"1,000"\n부산,"(2,000)"\n서울 소계,"1,000"\n'.encode("cp949"))
        out, err = self.run_script("import pandas as pd\nprint(len(pd.read_csv('매출.csv')))")
        self.assertEqual(out.strip(), "3")   # 값은 그대로
        for part in ("encoding='cp949'", "mc.to_number(df['금액'])", "(2,000) 은 음수", "mc.drop_total_rows(df)", "서울 소계"):
            self.assertIn(part, err)
        out, err = self.run_script("import mc_data as mc\nmc.read('매출.csv'); print('끝')")
        self.assertNotIn("[알림]", err)   # mc_data 안에서 부른 pandas 에는 알리지 않는다
        self.assertRegex(out, "끝\n.알림. 매출.csv 에 소계·합계 행이 있는데 빼지 않았습니다 .서울 소계")   # 안 빼고 끝나면 마지막에 알린다
        out, _ = self.run_script("import mc_data as mc\nmc.preview('매출.csv'); mc.drop_total_rows(mc.read('매출.csv'))")
        self.assertNotIn("빼지 않았습니다", out)
        with self.assertRaises(AssertionError):   # 끄면 원래대로 오류
            self.run_script("import pandas as pd\npd.read_csv('매출.csv')", MC_PYTHON_PLAIN="1")

    def test_glued_numbers_are_not_saved(self):
        (self.home / "매출.csv").write_text('지역,금액\n서울,"551,000"\n서울,"40,000"\n서울,"(2,000)"\n', encoding="utf-8")
        out, err = self.run_script(
            "import pandas as pd, mc_data as mc, os\n"
            "r = pd.read_csv('매출.csv').groupby('지역', as_index=False)['금액'].sum()\n"
            "for save in (lambda: r.to_excel('a.xlsx'), lambda: r.to_csv('a.csv'), lambda: mc.save(r, 'a.xlsx')):\n"
            "    try: save()\n"
            "    except ValueError as e: print(e)\n"
            "print(os.path.exists('a.xlsx'), os.path.exists('a.csv'), os.path.exists('generated/a.xlsx'))\n"
            "pd.DataFrame({'번호': ['1234567890123456'], '메모': ['1,200,300'], '큰돈': ['1,234,567,890,123']}).to_csv('ok.csv')")
        self.assertEqual(out.count("글자로 이어 붙었습니다"), 3)
        self.assertIn("False False False", out)
        self.assertTrue((self.home / "ok.csv").is_file())
        self.assertIn('mc.drop_total_rows(mc.read("매출.csv"))', err)

    def test_plain_table_stays_quiet(self):
        (self.home / "a.csv").write_text("name,n\nx,1\ny,2\n", encoding="utf-8")
        _, err = self.run_script("import pandas as pd\npd.read_csv('a.csv')")
        self.assertEqual(err, "")

    def test_fake_xls_and_other_sheets(self):
        rows = "<tr><td>00123</td><td>1,000</td></tr><tr><td>00124</td><td>(300)</td></tr>"
        (self.home / "erp.xls").write_bytes(f"<html><table><tr><th>코드</th><th>금액</th></tr>{rows}</table></html>".encode("cp949"))
        out, err = self.run_script(
            "import pandas as pd, openpyxl\ndf = pd.read_excel('erp.xls')\nprint(df['금액'].sum(), df['코드'][0])\n"
            "pd.read_html('erp.xls', encoding='cp949')\n"
            "with pd.ExcelWriter('b.xlsx') as w: df.to_excel(w, sheet_name='주문'); df.to_excel(w, sheet_name='품목 & 단가')\n"
            "openpyxl.load_workbook('b.xlsx')\npd.read_excel('b.xlsx')"
        )
        self.assertIn("700 00123", out)
        self.assertIn("앞의 0", err)
        self.assertEqual(err.count("시트가 2개 있습니다: 주문, 품목 & 단가"), 1)

    def test_plain_savefig_gets_the_same_chart_checks(self):
        (self.home / "매출.csv").write_text("지역,수량,금액\n서울,1,20000000\n부산,2,30000000\n서울,3,40000000\n", encoding="utf-8")
        out, _ = self.run_script(
            "import mc_data as mc, matplotlib.pyplot as plt\ndf = mc.read('매출.csv')\n"
            "for save in (lambda f: f.savefig('a.png'), lambda f: plt.savefig('a.png')):\n"
            "    fig, ax = plt.subplots(); ax.bar(df['지역'], df['수량'])\n"
            "    try: save(fig)\n"
            "    except ValueError as e: print(e)\n"
            "t = df.groupby('지역', as_index=False)['금액'].sum()\n"
            "fig, ax = plt.subplots(); ax.bar(t['지역'], t['금액']); fig.subplots_adjust(left=0.01); fig.savefig('b.png')\n"
            "print('왼쪽', plt.imread('b.png')[:, :3, :3].min())\n"
            "print(ax.yaxis.get_major_formatter()(12_000_000))")
        self.assertEqual(out.count("매출.csv: 지역, 수량, 금액"), 2)
        self.assertFalse((self.home / "a.png").exists())
        self.assertTrue((self.home / "b.png").is_file())
        self.assertIn("12,000,000", out)
        self.assertIn("왼쪽 1.0", out)   # 길어진 눈금 글자가 왼쪽 끝에서 잘리지 않는다

    def test_missing_file_still_fails_as_usual(self):
        out, _ = self.run_script("import pandas as pd\nfor f in (pd.read_csv, pd.read_excel):\n    try: f('none.xlsx')\n    except FileNotFoundError: print('ok')")
        self.assertEqual(out.split(), ["ok", "ok"])

    def test_bundled_font_backs_up_any_font(self):
        import matplotlib
        shutil.copy(Path(matplotlib.get_data_path()) / "fonts/ttf/STIXGeneral.ttf", self.home / "fonts")
        out, _ = self.run_script(
            "import matplotlib.pyplot as plt, seaborn as sns\nfrom matplotlib import font_manager as fm\n"
            "print(plt.rcParams['font.sans-serif'][0])\n"
            "sns.set_theme()\nprint([p.path if hasattr(p, 'path') else str(p) for p in fm.fontManager._find_fonts_by_props(fm.FontProperties())][-1])\n"
            "fig, ax = plt.subplots(); ax.set_title('x'); fig.savefig('a.png'); fig.savefig('a.pdf'); fig.savefig('a.svg')"
        )
        first, last = out.split("\n")[:2]
        self.assertEqual(first, "STIXGeneral")
        self.assertIn("STIXGeneral", last)


class Installer(unittest.TestCase):
    def test_python_libraries_match_the_runtime(self):
        lines = (ROOT / "runtime/requirements.txt").read_text(encoding="utf-8").splitlines()
        runtime = {line.split("==")[0].strip() for line in lines if "==" in line and not line.startswith("#")} - {"pip"}
        script = (ROOT / "install-python.ps1").read_text(encoding="utf-8-sig")
        listed = set()
        for body in re.findall(r"^\$(?:More)?Libs\s*=\s*@\(([^)]*)\)", script, re.M):
            listed |= set(re.findall(r"'([^']+)'", body))
        self.assertEqual(listed, runtime)


if __name__ == "__main__":
    unittest.main()
