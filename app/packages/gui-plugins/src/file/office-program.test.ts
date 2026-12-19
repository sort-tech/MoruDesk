import { describe, expect, test } from "bun:test"
import { officeProgram } from "./office-program"

describe("officeProgram", () => {
  test("names the program an office file or PDF opens in", () => {
    const ids = [
      "generated/지역별매출.xlsx",
      "a/b.XLS",
      "매출.csv",
      "발표.pptx",
      "old.ppt",
      "보고서.docx",
      "memo.rtf",
      "공문.hwpx",
      "옛공문.hwp",
      "manual.pdf",
    ].map((path) => officeProgram(path)?.id)

    expect(ids).toEqual([
      "excel",
      "excel",
      "excel",
      "powerpoint",
      "powerpoint",
      "word",
      "word",
      "hangul",
      "hangul",
      "pdf",
    ])
  })

  test("leaves other files without one", () => {
    expect(["notes.md", "chart.png", "index.html", "data.json", "xlsx.txt"].map(officeProgram)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ])
  })
})
