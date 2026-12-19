import { describe, expect, test } from "bun:test"
import { fileBadge, officeProgram } from "./file-program"

describe("fileBadge", () => {
  test("gives documents their program's badge and pictures, pages and notes their own", () => {
    const letters = [
      "C:\\ai\\files\\generated\\공문.hwpx",
      "generated/지역별 매출.xlsx",
      "발표.pptx",
      "보고서.docx",
      "manual.PDF",
      "차트.png",
      "index.html",
      "notes.md",
    ].map((path) => fileBadge(path)?.letter)

    expect(letters).toEqual(["H", "X", "P", "W", "PDF", "IMG", "WEB", "TXT"])
  })

  test("leaves source code and other files as plain paths", () => {
    expect(["src/app.ts", "build.py", "a.exe", "Makefile"].map(fileBadge)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ])
  })

  test("names an office program only for office files and PDFs", () => {
    expect(officeProgram("차트.png")).toBeUndefined()
    expect(officeProgram("공문.hwp")?.id).toBe("hangul")
  })
})
