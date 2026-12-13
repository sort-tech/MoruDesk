import { describe, expect, test } from "bun:test"
import type { DisplayList } from "@betteroffice/xlsx"
import { fitChartText } from "./sheet-frame"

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
