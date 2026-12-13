import { paintDisplayList, type DisplayList, type GridMeta, type WorkbookHandle } from "@betteroffice/xlsx"
import type { CellAddr } from "@betteroffice/xlsx/headless"
import { attempt } from "./sheet-cells"
import { fitNumber, type CellNumber } from "./sheet-numbers"
import { frozenSize } from "./sheet-paint"
import type { CutNumber, SheetViewport } from "./sheet-protocol"
import type { SheetFont } from "./sheet-styles"

// The workbook worker's frames: the display lists of one viewport, split into tiles where the engine refuses it whole,
// and their painting.

/** The most tiles a side of a frame splits into before the frame gives up. */
const maxSplit = 8

/**
 * How far a tile reaches past each of its seams, in CSS pixels. The engine draws pane dividers and cut tracks at a
 * frame's edges, which the next tile has to cover, and the seam falls inside a device pixel.
 */
const seamOverlap = 8

/** The least a chart's text shrinks to, as a share of its size: what is still too long is cut off. */
const smallest = 0.6

/** How far a cell's text keeps from the edge it is aligned to, as the engine draws it, in CSS pixels. */
const inset = 2

/** A number to fit: its cell's own font, and its column's whole width where frozen panes may cover part of it. */
export type SheetNumber = CellNumber & { readonly font: SheetFont; readonly column: number | undefined }

/** Where a sheet's numbers come from. */
export type SheetNumbers = {
  /** The workbook's own font. */
  readonly font: SheetFont
  /** The numbers at some cells; undefined for a cell that holds none, or one to leave as the engine draws it. */
  readonly read: (cells: readonly CellAddr[]) => readonly (SheetNumber | undefined)[]
}

type Ruler = Pick<OffscreenCanvasRenderingContext2D, "font" | "measureText">

type TextCommand = Extract<DisplayList["commands"][number], { readonly op: "text" }>

/** Part of a frame: its display list, where its origin sits in the frame, and where it starts to show. */
type Tile = {
  readonly list: DisplayList
  readonly x: number
  readonly y: number
  readonly clipX: number
  readonly clipY: number
}

/**
 * A frame of cells: the tiles that draw it, one display list for its grid and links, without draw commands, and the
 * viewport it shows.
 */
export type Frame = { readonly list: DisplayList; readonly tiles: readonly Tile[]; readonly viewport: SheetViewport }

/**
 * The cells of one viewport, as the engine draws them; `undefined` when even its smallest tiles fail. A `wider`
 * viewport around it is drawn instead when the engine takes it whole.
 */
export function drawFrame(
  workbook: WorkbookHandle,
  viewport: SheetViewport,
  frozen: { readonly rows: number; readonly cols: number },
  wider?: SheetViewport,
): Frame | undefined {
  const around = wider && attempt(() => workbook.displayList(wider))

  if (wider && around)
    return { list: around, tiles: [{ list: around, x: 0, y: 0, clipX: 0, clipY: 0 }], viewport: wider }

  const whole = attempt(() => workbook.displayList(viewport))

  if (whole) return { list: whole, tiles: [{ list: whole, x: 0, y: 0, clipX: 0, clipY: 0 }], viewport }

  // The engine refuses a viewport with too many cells, as a wide pane of narrow columns has. One row and one column of
  // the frame give its tracks, and so where its frozen panes end.
  const columns = attempt(() => workbook.displayList({ ...viewport, height: 1 }).grid)
  const rows = attempt(() => workbook.displayList({ ...viewport, width: 1 }).grid)

  if (!columns || !rows) return undefined

  const grid = {
    startRow: rows.startRow,
    rowIndices: rows.rowIndices,
    rowOffsets: rows.rowOffsets,
    startCol: columns.startCol,
    colIndices: columns.colIndices,
    colOffsets: columns.colOffsets,
  }

  return tiled(workbook, viewport, frozenSize(grid, frozen), grid, 2)
}

/**
 * Draws a frame's tiles with the cells' top-left corner at `origin`, in device pixels, each tile from its seam on, so a
 * tile covers the panes it repeats. Gives the numbers it could not write whole.
 */
export function paintFrame(
  context: OffscreenCanvasRenderingContext2D,
  frame: Frame,
  input: {
    readonly ratio: number
    readonly origin: { readonly x: number; readonly y: number }
    readonly numbers: SheetNumbers | undefined
  },
): CutNumber[] {
  const ratio = input.ratio
  const origin = input.origin
  // SAFETY: the painter draws through the members a worker's 2D context shares with the window's. Only the window's
  // context type is declared, and it has focus and attribute members the worker's lacks, hence the double cast.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const painter = context as unknown as CanvasRenderingContext2D

  return frame.tiles.flatMap((tile) => {
    const at = { x: origin.x + tile.x * ratio, y: origin.y + tile.y * ratio }
    const fitted = fitNumbers(context, fitChartText(context, tile.list), input.numbers)
    const list = fitted.list

    if (tile.clipX === 0 && tile.clipY === 0) {
      paintDisplayList(painter, list, ratio, at)

      return fitted.cut
    }

    context.save()
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.beginPath()
    context.rect(
      Math.round(origin.x + tile.clipX * ratio),
      Math.round(origin.y + tile.clipY * ratio),
      context.canvas.width,
      context.canvas.height,
    )
    context.clip()
    paintDisplayList(painter, list, ratio, at)
    context.restore()

    return fitted.cut
  })
}

/**
 * MultiCode: the engine gives a chart's text a box as wide as it guesses the text to be in Calibri, and cuts off what
 * passes it. In a wider font, on a computer without Calibri, an axis then read 2500000 for 25000000. Such text shrinks
 * to its box instead.
 */
export function fitChartText(context: Ruler, list: DisplayList) {
  const font = context.font

  const commands = list.commands.map((command) => {
    if (command.op !== "text" || !command.chart || !command.clip || !command.text) return command

    context.font = textFont(command)

    const width = context.measureText(command.text).width

    return width > command.clip.w && command.clip.w > 0
      ? { ...command, fontSize: command.fontSize * Math.max(smallest, command.clip.w / width) }
      : command
  })

  context.font = font

  return { ...list, commands }
}

/**
 * MultiCode: writes every number that passes its cell's edge as Excel would, as `fitNumber` does, and lists those not
 * written whole. Text stays as the engine draws it, whatever its alignment: only the cells tell it from a number.
 * Without `numbers`, as for a workbook whose styles cannot be read, every number stays too.
 */
export function fitNumbers(context: Ruler, list: DisplayList, numbers: SheetNumbers | undefined) {
  if (!numbers) return { list, cut: [] }

  const font = context.font

  const wide = list.commands.flatMap((command, index) => {
    if (command.op !== "text" || command.chart || !command.clip || !command.text) return []

    if (digitsWidth(context, textFont(command), command.text) <= command.clip.w - inset) return []

    const place = list.grid && placeOf(command.clip, list.grid)

    return place ? [{ command: { ...command, clip: command.clip }, index, place }] : []
  })

  const found = wide.length ? numbers.read(wide.map((text) => text.place.cell)) : []
  const digit = digitsWidth(context, cssFont(numbers.font), "0")
  const commands = [...list.commands]

  const cut = wide.flatMap(({ command, index, place }, position) => {
    const number = found[position]

    // Text that spreads over blank cells starts in one of them, which holds no number.
    if (!number || number.text !== command.text) return []

    const drawn = fitNumber(number, {
      // The whole cell counts, not the part of its first column that a frozen pane leaves in sight.
      width: command.clip.w + Math.max(0, (number.column ?? 0) - place.shown),
      drawn: (text) => digitsWidth(context, textFont(command), text),
      named: (text) => digitsWidth(context, cssFont(number.font), text),
      digit,
      sameFont: number.font.family === numbers.font.family,
    })

    commands[index] = { ...command, text: drawn.text, fontSize: command.fontSize * drawn.scale }

    return drawn.text === command.text ? [] : [{ ...place.cell, text: command.text }]
  })

  context.font = font

  return { list: { ...list, commands }, cut }
}

/**
 * The cell a text is cut off at, by where the box it is cut to starts, and how much of the cell's column the grid
 * shows; undefined when the box starts at no cell, as a merged one that starts past the screen's edge does.
 */
function placeOf(clip: NonNullable<TextCommand["clip"]>, grid: GridMeta) {
  const near = (edge: number) => (offset: number) => Math.abs(offset - edge) < 0.05
  // A hidden track starts where the one after it does.
  const left = grid.colOffsets.findLastIndex(near(clip.x))
  const top = grid.rowOffsets.findLastIndex(near(clip.y))

  if (left < 0 || top < 0 || left === grid.colOffsets.length - 1) return undefined

  return {
    cell: {
      row: grid.rowIndices?.[top] ?? grid.startRow + top,
      col: grid.colIndices?.[left] ?? grid.startCol + left,
    },
    shown: grid.colOffsets[left + 1] - grid.colOffsets[left],
  }
}

/**
 * A number's width in a font with every digit as wide as a 0, as Excel counts it. In a font with a narrow 1, numbers of
 * one length would otherwise come out in different sizes, and some of them shorter, down one column.
 */
function digitsWidth(context: Ruler, font: string, text: string) {
  context.font = font

  return context.measureText(text.replace(/\d/g, "0")).width
}

/** A text's font as the painter sets it: only a cell's font is quoted. */
function textFont(command: TextCommand) {
  const font = {
    family: command.fontFamily,
    size: command.fontSize,
    bold: command.bold ?? false,
    italic: command.italic ?? false,
  }

  return cssFont(font, !command.chart)
}

/** A font as CSS writes it; sizes are in points. */
function cssFont(font: SheetFont, quoted = true) {
  const style = `${font.italic ? "italic " : ""}${font.bold ? "bold " : ""}`
  const family = font.family
  const families = !family ? "sans-serif" : quoted ? `"${family.replace(/"/g, '\\"')}", sans-serif` : family

  return `${style}${((font.size ?? 11) * 4) / 3}px ${families}`
}

/**
 * A frame split into `split` tiles a side, each under the engine's cap. A tile past the first along an axis asks for
 * the frozen panes too, as every viewport has them, so the cells past them start just before its seam.
 */
function tiled(
  workbook: WorkbookHandle,
  viewport: SheetViewport,
  panes: { readonly width: number; readonly height: number },
  grid: GridMeta,
  split: number,
): Frame | undefined {
  const columns = segments(viewport.width, panes.width, split)
  const rows = segments(viewport.height, panes.height, split)
  const tiles: Tile[] = []

  const complete = rows.every((row) =>
    columns.every((column) => {
      const x = column.start === 0 ? 0 : column.start - seamOverlap - panes.width
      const y = row.start === 0 ? 0 : row.start - seamOverlap - panes.height
      // A tile but the last along an axis reaches past its end, which the next tile paints over.
      const right = column.end === viewport.width ? column.end : column.end + seamOverlap
      const bottom = row.end === viewport.height ? row.end : row.end + seamOverlap

      const list = attempt(() =>
        workbook.displayList({ x: viewport.x + x, y: viewport.y + y, width: right - x, height: bottom - y }),
      )

      if (list) tiles.push({ list, x, y, clipX: column.start, clipY: row.start })

      return !!list
    }),
  )

  if (complete) {
    const hyperlinks = tiles.flatMap((tile) => tile.list.hyperlinks ?? [])

    return { list: { width: viewport.width, height: viewport.height, commands: [], grid, hyperlinks }, tiles, viewport }
  }

  if (split >= maxSplit) return undefined

  return tiled(workbook, viewport, panes, grid, split + 1)
}

/** Even spans of a side, the first holding the frozen panes whole; a seam inside them is dropped. */
function segments(size: number, panes: number, split: number) {
  const starts = Array.from({ length: split }, (_, part) => Math.round((part * size) / split)).filter(
    (start, part) => part === 0 || (start >= panes + seamOverlap && start < size),
  )

  return starts.map((start, part) => ({ start, end: starts[part + 1] ?? size }))
}
