// MultiCode: numbers wider than their column. The engine cuts them off at the cell's edge, so 1234567890 read 34567890.
// Excel never shows part of a number: it rounds what it may, and fills the cell with # signs where that is not enough.
//
// Whether a number is too wide is for Excel to say, not for the pixels here: the engine makes every column as wide as
// the workbook's font would be in Calibri 11, so a number that fits in Excel can pass its cell. Such a number, and any
// that Excel might show, is drawn whole, only smaller.

/** The pixels of a digit of Calibri 11, which the engine counts every column's width in. */
const engineDigit = 7

/** What Excel keeps free beside a number, in the engine's pixels: at the least, and when it rounds one. */
const padding = { least: 2, rounding: 5 }

/** How far past its column a number has to reach before it is certain that Excel does not show it. */
const certain = { sameFont: 1.06, otherFont: 1.2 }

/** A number as its cell holds it. */
export type CellNumber = {
  /** As the cell's format writes it. */
  readonly text: string
  readonly value: number
  /** Whether the cell has no format of its own, so the number may be rounded to fit, as in Excel. */
  readonly general: boolean
  /** Whether the cell is set to shrink its text until it fits. */
  readonly shrink: boolean
}

/** A cell, in the engine's pixels, and the widths that texts and digits have in it. */
export type NumberCell = {
  readonly width: number
  /** A text's width as it is drawn here. */
  readonly drawn: (text: string) => number
  /** A text's width in the font the cell names. */
  readonly named: (text: string) => number
  /** A digit's width in the workbook's font, which Excel counts the column's width in. */
  readonly digit: number
  /** Whether the cell's font is the workbook's, so that both widths are off alike where the font is missing. */
  readonly sameFont: boolean
}

/** What to draw for a number, and at what share of its size. */
export function fitNumber(number: CellNumber, cell: NumberCell) {
  const ratio = cell.digit / engineDigit
  const sized = (text: string) => ({ text, scale: Math.min(1, (cell.width - padding.least) / cell.drawn(text)) })
  const over = cell.named(number.text) / ((cell.width - padding.least) * ratio)

  if (cell.width > padding.least && (number.shrink || over <= (cell.sameFont ? certain.sameFont : certain.otherFont)))
    return sized(number.text)

  const fits = (text: string) => cell.named(text) <= (cell.width - padding.rounding) * ratio
  const short = number.general ? [...fewerDecimals(number), ...powers(number.value)].find(fits) : undefined

  if (short) return sized(short)

  return { text: "#".repeat(Math.max(1, Math.floor((cell.width - padding.least) / cell.drawn("#")))), scale: 1 }
}

/** A number with ever fewer decimals, down to none; never as 0, which it is not. */
function fewerDecimals(number: CellNumber) {
  const decimals = /^-?\d+\.(\d+)$/.exec(number.text)?.[1].length ?? 0

  return Array.from({ length: decimals }, (_, dropped) => number.value.toFixed(decimals - 1 - dropped))
    .filter((text) => Number(text) !== 0)
    .map((text) => (text.includes(".") ? text.replace(/\.?0+$/, "") : text))
}

/** A number as a power of ten, as Excel writes it, such as 1.23E+09, rounded to ever fewer digits. */
function powers(value: number) {
  return [5, 4, 3, 2, 1, 0].map((digits) => {
    const [mantissa, exponent] = value.toExponential(digits).split("e")
    const short = mantissa.includes(".") ? mantissa.replace(/\.?0+$/, "") : mantissa

    return `${short}E${exponent[0]}${exponent.slice(1).padStart(2, "0")}`
  })
}
