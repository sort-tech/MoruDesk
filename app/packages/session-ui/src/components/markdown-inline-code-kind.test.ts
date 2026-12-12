import { describe, expect, test } from "bun:test"
import { inlineCodeKind } from "./markdown-inline-code-kind"

describe("inlineCodeKind", () => {
  test.each([
    "app.tsx",
    "app.tsx:42",
    "app.tsx#L42-L55",
    "src/file.ts",
    "C:\\tmp\\out.html",
    "/etc/hosts",
    "app/(auth)/[id]/page.tsx",
    "console.log",
    "Dockerfile",
    "Makefile:12",
    "lnx:/home/me/out/video.mp4",
    "win:C:\\Users\\me\\a.png",
    "C:\\Users\\me\\Documents\\기본 프로젝트\\generated\\개인정보동의서.hwpx",
    "C:\\Program Files\\a b\\run.log",
    "generated/지역별 매출.xlsx",
    "2026년 보고서.pptx",
  ])("treats %s as a possible path", (text) => {
    expect(inlineCodeKind(text)).toBe("path")
  })

  test.each([
    "value",
    "readme",
    "1.2.3",
    "127.0.0.1:8080",
    "foo(bar)",
    "a = b",
    "<App />",
    "src/**/*.ts",
    "{ a: 1 }",
    "...",
    "ftp://x/y",
    "\\\\host\\share\\x.ts",
    "//host/share/x.ts",
    "\\\\host\\my share\\x.docx",
    "npm run build",
    "cat a.txt | sort",
    "C:\\Program Files\\a b",
    "const a = b.c",
  ])("leaves %s as code", (text) => {
    expect(inlineCodeKind(text)).toBeUndefined()
  })

  test("detects http urls", () => {
    expect(inlineCodeKind("https://opencode.ai/docs")).toBe("url")
  })
})
