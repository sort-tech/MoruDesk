import { describe, expect, test } from "bun:test"
import { fitNumber, type NumberCell } from "./sheet-numbers"

// Calibri's widths, as shares of its size.
const widths: Record<string, number> = {
  ",": 0.25,
  ".": 0.252,
  "-": 0.306,
  "+": 0.498,
  E: 0.488,
  "#": 0.498,
  " ": 0.226,
}

/** Measures text in a font as wide as Calibri, or wider by a share, at a size in points. */
const ruler =
  (points: number, wider = 1) =>
  (text: string) =>
    [...text].reduce((total, letter) => total + (widths[letter] ?? 0.507), 0) * points * (4 / 3) * wider

/** A cell of a workbook in Calibri 11, as wide as Excel makes a column by default unless told otherwise. */
function cell(input: Partial<NumberCell> = {}): NumberCell {
  return { width: 64, drawn: ruler(11), named: ruler(11), digit: ruler(11)("0"), sameFont: true, ...input }
}

const general = (value: number, text = String(value)) => ({ text, value, general: true, shrink: false })

const formatted = (text: string) => ({ text, value: 1, general: false, shrink: false })

describe("fitNumber", () => {
  test("shows what Excel shows in a column of the default width", () => {
    expect(fitNumber(general(12345678), cell())).toEqual({ text: "12345678", scale: 1 })
    expect(fitNumber(formatted("1,234,567"), cell())).toEqual({ text: "1,234,567", scale: 1 })
    expect(fitNumber(general(1 / 3, "0.33333333333"), cell())).toEqual({ text: "0.333333", scale: 1 })
    expect(fitNumber(general(12345678.9876, "12345678.988"), cell())).toEqual({ text: "12345679", scale: 1 })
    expect(fitNumber(general(1234567890), cell())).toEqual({ text: "1.23E+09", scale: 1 })
    expect(fitNumber(general(1234567890123, "1.23457E+12"), cell())).toEqual({ text: "1.23E+12", scale: 1 })
  })

  test("fills the cell with # signs for a formatted number, an amount or a date that Excel does not show", () => {
    for (const text of ["1,234,567,890", "₩1,234,567,890", " ₩1,234,567,890 ", "1,234,567,890원", "2025년 12월 09일"])
      expect(fitNumber(formatted(text), cell())).toEqual({ text: "########", scale: 1 })

    // Its format sets the decimals, so it is not rounded.
    expect(fitNumber({ ...formatted("1234567.8900"), value: 1234567.89 }, cell()).text).toBe("########")
  })

  test("shows a number whole that fits in Excel and not in the font drawn here", () => {
    const drawn = ruler(11, 1.2)
    const shown = fitNumber(formatted("1,234,567"), cell({ drawn, named: drawn, digit: drawn("0") }))

    expect(shown.text).toBe("1,234,567")
    expect(shown.scale).toBeCloseTo(62 / drawn("1,234,567"))
  })

  test("shows a number whole in a workbook whose own font is larger than the engine takes it to be", () => {
    // Excel makes the column of a workbook in 16 points wider than the engine does, and ten digits fit in it.
    const named = ruler(16)
    const shown = fitNumber(general(1234567890), cell({ width: 80, drawn: named, named, digit: named("0") }))

    expect(shown.text).toBe("1234567890")
    expect(shown.scale).toBeCloseTo(78 / named("1234567890"))
  })

  test("shows a number whole where it is not certain that Excel does not", () => {
    // A digit too many by a little, and a font that may be missing here.
    expect(fitNumber(formatted("123456789"), cell()).text).toBe("123456789")
    expect(fitNumber(formatted("1234567890"), cell({ sameFont: false })).text).toBe("1234567890")
    expect(fitNumber(formatted("1234567890"), cell()).text).toBe("########")
  })

  test("shrinks a number as far as it takes in a cell set to shrink its text", () => {
    const shown = fitNumber({ ...formatted("1,234,567,890.00"), shrink: true }, cell({ width: 30 }))

    expect(shown.text).toBe("1,234,567,890.00")
    expect(shown.scale).toBeCloseTo(28 / ruler(11)("1,234,567,890.00"))
  })

  test("never rounds a number to 0", () => {
    expect(fitNumber(general(0.00012345, "0.00012345"), cell({ width: 22 })).text).toBe("##")
  })

  test("draws one # sign in a cell too narrow for any", () => {
    expect(fitNumber(formatted("1,234"), cell({ width: 5 })).text).toBe("#")
    expect(fitNumber({ ...formatted("1,234"), shrink: true }, cell({ width: 1 })).text).toBe("#")
  })
})
