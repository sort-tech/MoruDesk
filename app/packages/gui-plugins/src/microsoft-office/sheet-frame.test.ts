import { describe, expect, test } from "bun:test"
import type { DisplayList } from "@betteroffice/xlsx"
import type { CellAddr } from "@betteroffice/xlsx/headless"
import { fitChartText, fitNumbers, type SheetNumbers } from "./sheet-frame"

/** Measures every character as wide as the font is high, and keeps the fonts it was given. */
function ruler() {
  const fonts: string[] = []

  return {
    fonts,
    get font() {
      return fonts.at(-1) ?? "10px sans-serif"
    },
    set font(value: string) {
      fonts.push(value)
    },
    measureText(text: string) {
      // SAFETY: only the width is read.
      return { width: text.length * Number(/([\d.]+)px/.exec(this.font)?.[1]) } as TextMetrics
    },
  }
}

function text(input: { readonly text: string; readonly width: number; readonly chart?: boolean }) {
  return {
    op: "text" as const,
    x: 0,
    y: 0,
    text: input.text,
    fontSize: 7.5,
    color: "#000000",
    align: "left" as const,
    clip: { x: 0, y: 0, w: input.width, h: 12 },
    chart: input.chart ?? true,
  }
}

function sizes(commands: DisplayList["commands"]) {
  const context = ruler()
  // SAFETY: only the commands are read; the grid is not.
  const list = { width: 100, height: 100, commands } as DisplayList

  return fitChartText(context, list).commands.map((command) => (command.op === "text" ? command.fontSize : undefined))
}

describe("fitChartText", () => {
  test("shrinks a chart's text to its box, and no further than is readable", () => {
    expect(sizes([text({ text: "25000000", width: 64 })])).toEqual([6])
    expect(sizes([text({ text: "25000000", width: 8 })])).toEqual([4.5])
  })

  test("leaves text that fits, and the text of cells", () => {
    expect(sizes([text({ text: "2500", width: 40 }), text({ text: "25000000", width: 8, chart: false })])).toEqual([
      7.5, 7.5,
    ])
  })
})

/** Columns of 64 pixels and rows of 20. The second column is partly behind a frozen first one, and two are skipped. */
const grid = {
  startRow: 0,
  startCol: 0,
  rowOffsets: [0, 20, 40],
  colOffsets: [0, 64, 98, 162, 226],
  colIndices: [0, 3, 4, 5],
}

function cell(input: {
  readonly text: string
  readonly x: number
  readonly width: number
  readonly align?: "left" | "right" | "center"
}) {
  return {
    op: "text" as const,
    x: input.x,
    y: 14,
    text: input.text,
    fontSize: 7.5,
    color: "#000000",
    align: input.align ?? ("right" as const),
    clip: { x: input.x, y: 0, w: input.width, h: 20 },
  }
}

const font = { family: "Calibri", size: 5.25, bold: false, italic: false }

/** A sheet's numbers by column, in a font whose digits are seven pixels wide, and what was asked of it. */
function sheet(numbers: Record<number, string>, column?: number) {
  const asked: CellAddr[] = []

  const source: SheetNumbers = {
    font,
    read: (cells) => {
      asked.push(...cells)

      return cells.map((cell) => {
        const text = numbers[cell.col]

        return text ? { text, value: 1234567890, general: false, shrink: false, font, column } : undefined
      })
    },
  }

  return { asked, source }
}

function fit(commands: DisplayList["commands"], source: SheetNumbers | undefined, context = ruler()) {
  // SAFETY: only the grid and the commands are read.
  const fitted = fitNumbers(context, { width: 226, height: 40, commands, grid } as DisplayList, source)

  return {
    cut: fitted.cut,
    texts: fitted.list.commands.map((command) => (command.op === "text" ? command.text : undefined)),
    sizes: fitted.list.commands.map((command) => (command.op === "text" ? command.fontSize : undefined)),
  }
}

describe("fitNumbers", () => {
  const long = "1,234,567,890"

  test("fills a cell too narrow for its number with # signs, whatever its alignment, and keeps the number", () => {
    for (const align of ["left", "right", "center"] as const) {
      const fitted = fit([cell({ text: long, x: 0, width: 64, align })], sheet({ 0: long }).source)

      expect(fitted.texts).toEqual(["######"])
      expect(fitted.cut).toEqual([{ row: 0, col: 0, text: long }])
    }
  })

  test("leaves text, aligned as a number or not, and what a chart draws", () => {
    const commands = [
      cell({ text: "1234567890123", x: 0, width: 64 }),
      // Spreads to the left over the blank cell it starts in.
      cell({ text: "1234567890123", x: 98, width: 108 }),
      { ...cell({ text: long, x: 0, width: 64 }), chart: true },
    ]

    const fitted = fit(commands, sheet({}).source)

    expect(fitted.texts).toEqual(["1234567890123", "1234567890123", long])
    expect(fitted.sizes).toEqual([7.5, 7.5, 7.5])
    expect(fitted.cut).toEqual([])
  })

  test("leaves every number of a workbook whose styles are unknown", () => {
    expect(fit([cell({ text: long, x: 0, width: 64 })], undefined).texts).toEqual([long])
  })

  test("does not ask for cells whose text fits", () => {
    const { asked, source } = sheet({ 0: "123" })

    fit([cell({ text: "123", x: 0, width: 64 })], source)

    expect(asked).toEqual([])
  })

  test("shrinks a number that fits in Excel, where the engine draws it wider", () => {
    // Nine digits of the workbook's font make 63 pixels, and 90 in the font drawn.
    const fitted = fit([cell({ text: "123456789", x: 0, width: 64 })], sheet({ 0: "123456789" }).source)

    expect(fitted.texts).toEqual(["123456789"])
    expect(fitted.sizes[0]).toBeCloseTo((7.5 * 62) / 90)
    expect(fitted.cut).toEqual([])
  })

  test("fits numbers of one length alike in a font with a narrow 1", () => {
    const commands = ["1111111", "8888888"].map((text) => cell({ text, x: 0, width: 64 }))
    // SAFETY: only the width is read.
    const measureText = (text: string) => ({ width: text.replace(/1/g, "").length * 10 }) as TextMetrics

    const source: SheetNumbers = {
      font,
      read: () =>
        ["1111111", "8888888"].map((text) => ({
          text,
          value: Number(text),
          general: false,
          shrink: true,
          font,
          column: undefined,
        })),
    }

    const sizes = fit(commands, source, { ...ruler(), measureText }).sizes

    expect(sizes[0]).toBeLessThan(7.5)
    expect(sizes[0]).toBe(sizes[1])
  })

  test("goes by the whole cell where a frozen pane covers part of it", () => {
    const { asked, source } = sheet({ 3: "12345" }, 64)
    const fitted = fit([cell({ text: "12345", x: 64, width: 34 })], source)

    expect(asked).toEqual([{ row: 0, col: 3 }])
    expect(fitted).toEqual({ cut: [], texts: ["12345"], sizes: [7.5] })
  })

  test("goes by the cells merged with it, past the screen's edge too", () => {
    expect(fit([cell({ text: long, x: 98, width: 132 })], sheet({ 4: long }).source).texts).toEqual([long])

    const longer = `${long},123,456`

    expect(fit([cell({ text: longer, x: 162, width: 132 })], sheet({ 5: longer }).source).texts).toEqual([
      "#############",
    ])
  })
})
