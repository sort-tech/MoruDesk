"""config/ 의 파이썬 도구(mc_data.py, media-mcp.py)와 설치 스크립트의 라이브러리 목록 확인. CI 와 PC 에서: python -m unittest discover -s tests"""
import contextlib
import importlib.util
import io
import re
import sys
import tempfile
import unittest
import urllib.error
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

    def test_real_xlsx_and_broken_file(self):
        path = Path(self.dir.name) / "a.xlsx"
        self.pd.DataFrame({"지역": ["서울"], "금액": [7]}).to_excel(path, index=False)
        self.assertEqual(self.mc.read(path)["금액"].sum(), 7)
        broken = Path(self.dir.name) / "b.xls"
        broken.write_bytes(b"\x01\x02\x00\x03" * 50)
        with self.assertRaises(Exception):
            quiet(self.mc.read, broken)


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
