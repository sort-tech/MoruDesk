import type { CellRange } from "@betteroffice/xlsx/headless"
import { parseRange } from "./sheet-cells"

// MultiCode: the engine draws a chart only when it holds the copy of its cells that Excel saves inside the chart.
// openpyxl and other tools save the cells' addresses alone, and such a chart came out as an empty box. This writes the
// copy into those charts, in memory, before the engine opens the file.
//
// A wrong chart is worse than an empty one, so a chart is filled whole or not at all, and only a plain one whose every
// reference reads as Excel would read it. Any doubt leaves the chart, and the file, as they were.

/** A cell as a chart needs it. `other` is an error or a truth value, which a chart does not draw as it stands. */
export type ChartCell = {
  readonly kind: "number" | "text" | "empty" | "other"
  readonly number: number | undefined
  /** The cell's text as the sheet shows it. */
  readonly text: string
}

/** Reads a range of the sheet with this name; undefined when its cells cannot be read or some of them are hidden. */
export type ReadChartCells = (sheet: string, range: CellRange) => readonly ChartCell[] | undefined

/** A larger file opens as it is: filling its charts means opening it twice. */
const maxFile = 20 * 1024 * 1024
/** A chart part larger than this stays as it is: charts without saved cells are a few kilobytes. */
const maxPart = 2 * 1024 * 1024
const maxCells = 10_000

/** The charts the engine draws as Excel does from plain columns of labels and numbers. */
const plain: ReadonlySet<string> = new Set(["barChart", "lineChart", "areaChart", "pieChart", "doughnutChart"])

const reference = /<((?:[\w.-]+:)?)(numRef|strRef)>([\s\S]*?)<\/\1\2>/g

/**
 * The workbook with the cells copied into every chart that lacks them; undefined when no chart does, or when the file is
 * not an archive this understands. Nothing is read from the sheets unless a chart needs it.
 */
export async function fillCharts(file: Uint8Array, read: ReadChartCells): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const archive = file.length <= maxFile ? readArchive(file) : undefined

  if (!archive) return undefined

  const parts = archive.entries.filter((entry) => /^xl\/charts\/[^/]+\.xml$/i.test(entry.name) && entry.size <= maxPart)
  const filled = new Map<Entry, Uint8Array>()

  for (const part of parts) {
    const bytes = await readEntry(file, part)

    if (!bytes) continue

    const xml = new TextDecoder().decode(bytes)
    const next = fillChart(xml, read)

    if (next !== xml) filled.set(part, new TextEncoder().encode(next))
  }

  return filled.size > 0 ? writeArchive(file, archive, filled) : undefined
}

/** The text of one part of an .xlsx file, such as `xl/styles.xml`; undefined when the file is not readable here. */
export async function readPart(file: Uint8Array, name: string) {
  const entry = readArchive(file)?.entries.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase())
  const bytes = entry && (await readEntry(file, entry))

  return bytes && new TextDecoder().decode(bytes)
}

/** A chart's XML with the cells copied into it; the same XML unless all of it can be filled for certain. */
export function fillChart(xml: string, read: ReadChartCells) {
  const types = [...xml.matchAll(/<(?:[\w.-]+:)?(\w+Chart)>/g)].map((match) => match[1])
  const type = types[0]

  if (types.length !== 1 || !type || !plain.has(type)) return xml

  // A copy with even one point is Excel's own. Labels in levels, date axes, stacks and charts in charts are not plain.
  if (/<(?:[\w.-]+:)?(?:pt|multiLvlStrRef|dateAx|errBars|trendline)[\s>]/.test(xml)) return xml

  if (/<(?:[\w.-]+:)?grouping\s+val="(?:stacked|percentStacked)"/.test(xml)) return xml

  const references = [...xml.matchAll(reference)].map((match) => fillReference(xml, match, type, read))

  if (references.some((filled) => !filled)) return xml

  const lengths = new Set(references.flatMap((filled) => (filled?.points === undefined ? [] : [filled.points])))

  // Labels and numbers of different lengths are paired in ways of Excel's own.
  if (lengths.size !== 1) return xml

  return references.reduceRight(
    (text, filled) => (filled ? text.slice(0, filled.start) + filled.xml + text.slice(filled.end) : text),
    xml,
  )
}

/** One reference with its cells, and how many points it gives the chart; undefined when it is not certain. */
function fillReference(xml: string, match: RegExpExecArray, type: string, read: ReadChartCells) {
  const [whole, prefix = "", , body = ""] = match
  const start = match.index
  const end = start + whole.length
  const role = /<(?:[\w.-]+:)?(tx|cat|val)>\s*$/.exec(xml.slice(Math.max(0, start - 80), start))?.[1]
  const formula = /<(?:[\w.-]+:)?f>([^<]*)<\/(?:[\w.-]+:)?f>/.exec(body)?.[1]
  const target = formula === undefined ? undefined : parseReference(unescape(formula))

  if (!role || formula === undefined || !target) return undefined

  const range = target.range

  if (range.top !== range.bottom && range.left !== range.right) return undefined

  const cells = read(target.sheet, range)

  if (!cells?.length || cells.some((cell) => cell.kind === "other")) return undefined

  const tag = (name: string, content: string) => `<${prefix}${name}>${content}</${prefix}${name}>`

  const copy = (values: readonly string[]) =>
    `<${prefix}ptCount val="${values.length}"/>${values
      .flatMap((value, index) =>
        value === "" ? [] : [`<${prefix}pt idx="${index}">${tag("v", escape(value))}</${prefix}pt>`],
      )
      .join("")}`

  if (role === "tx") {
    if (cells.length !== 1) return undefined

    const texts = cells.map((cell) => cell.text)

    return { start, end, points: undefined, xml: tag("strRef", tag("f", formula) + tag("strCache", copy(texts))) }
  }

  // Written out instead of referred to: the engine reads a reference again by itself, and shows a date as its number.
  if (role === "cat")
    return { start, end, points: cells.length, xml: tag("strLit", copy(cells.map((cell) => cell.text))) }

  const round = type === "pieChart" || type === "doughnutChart"
  const gaps = round || type === "barChart"
  const numbers = cells.map((cell) => cell.number)

  // Excel draws text as zero, a gap in a line by a setting of its own, and a negative slice as a positive one.
  if (cells.some((cell) => cell.kind === "text" || (cell.kind === "empty" && !gaps))) return undefined

  if (!cells.some((cell) => cell.kind === "number") || (round && numbers.some((value) => (value ?? 0) < 0)))
    return undefined

  const values = copy(numbers.map((value) => (value === undefined ? "" : String(value))))

  return {
    start,
    end,
    points: cells.length,
    xml: tag("numRef", tag("f", formula) + tag("numCache", tag("formatCode", "General") + values)),
  }
}

/** The sheet and cells of a formula such as `'1분기 실적'!$B$2:$B$6`; undefined for anything but one plain range. */
export function parseReference(formula: string) {
  const match = /^(?:'((?:[^']|'')+)'|([^'!,()]+))!([^!,()]+)$/.exec(formula.trim())

  if (!match) return undefined

  const range = parseRange(match[3])

  if (!range || (range.bottom - range.top + 1) * (range.right - range.left + 1) > maxCells) return undefined

  return { sheet: match[1]?.replaceAll("''", "'") ?? match[2], range }
}

function unescape(text: string) {
  // The ampersand goes last, so "&amp;lt;" reads as "&lt;" and no further.
  return text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&")
}

function escape(text: string) {
  return (
    text
      // Characters XML cannot hold.
      // oxlint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
  )
}

type Entry = {
  readonly name: string
  readonly method: number
  readonly packed: number
  readonly size: number
  /** Where the entry's local header starts. */
  readonly offset: number
  /** Where the entry's record starts and ends in the archive's directory. */
  readonly record: { readonly start: number; readonly end: number }
}

type Archive = {
  readonly entries: readonly Entry[]
  /** Where the directory starts, right past the last entry, and where the record that closes the archive starts. */
  readonly directory: number
  readonly tail: number
}

const signature = { local: 0x04034b50, record: 0x02014b50, tail: 0x06054b50 }

function view(bytes: Uint8Array) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

/** The archive's directory; undefined for a damaged, encrypted or zip64 archive. */
function readArchive(file: Uint8Array): Archive | undefined {
  const data = view(file)
  const first = Math.max(0, file.length - 22 - 0xffff)
  const tail = findTail(data, file.length - 22, first)

  if (tail === undefined) return undefined

  const count = data.getUint16(tail + 10, true)
  const directory = data.getUint32(tail + 16, true)
  const entries: Entry[] = []
  let at = directory

  for (let index = 0; index < count; index++) {
    if (at + 46 > tail || data.getUint32(at, true) !== signature.record) return undefined

    const name = data.getUint16(at + 28, true)
    const end = at + 46 + name + data.getUint16(at + 30, true) + data.getUint16(at + 32, true)
    const encrypted = (data.getUint16(at + 8, true) & 1) === 1

    if (end > tail || encrypted) return undefined

    entries.push({
      name: new TextDecoder().decode(file.subarray(at + 46, at + 46 + name)),
      method: data.getUint16(at + 10, true),
      packed: data.getUint32(at + 20, true),
      size: data.getUint32(at + 24, true),
      offset: data.getUint32(at + 42, true),
      record: { start: at, end },
    })
    at = end
  }

  // Anything between the directory and the closing record, such as zip64 records, is not copied, so it is not accepted.
  return at === tail ? { entries, directory, tail } : undefined
}

function findTail(data: DataView, last: number, first: number) {
  for (let at = last; at >= first; at--) if (data.getUint32(at, true) === signature.tail) return at

  return undefined
}

async function readEntry(file: Uint8Array, entry: Entry) {
  const data = view(file)

  if (entry.offset + 30 > file.length || data.getUint32(entry.offset, true) !== signature.local) return undefined

  const start = entry.offset + 30 + data.getUint16(entry.offset + 26, true) + data.getUint16(entry.offset + 28, true)
  const packed = file.slice(start, start + entry.packed)

  if (packed.length !== entry.packed) return undefined

  if (entry.method === 0) return packed

  if (entry.method !== 8) return undefined

  return inflate(packed)
}

/** Unpacks a part, and gives up on a damaged one or one that grows past the size it may have, whatever it claims. */
async function inflate(packed: Uint8Array<ArrayBuffer>) {
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let size = 0

  try {
    while (true) {
      const next = await reader.read()

      if (next.done) return new Uint8Array(await new Blob(chunks).arrayBuffer())

      size += next.value.length

      if (size > maxPart) {
        await reader.cancel()

        return undefined
      }

      chunks.push(next.value)
    }
  } catch {
    return undefined
  }
}

/** The archive with some entries replaced: the new ones follow the old, and the directory points at them. */
function writeArchive(file: Uint8Array, archive: Archive, replaced: ReadonlyMap<Entry, Uint8Array>) {
  const pieces: Uint8Array[] = [file.subarray(0, archive.directory)]
  const directory = file.slice(archive.directory, archive.tail)
  const records = view(directory)
  let offset = archive.directory

  replaced.forEach((content, entry) => {
    const name = file.subarray(
      entry.record.start + 46,
      entry.record.start + 46 + view(file).getUint16(entry.record.start + 28, true),
    )
    const header = new Uint8Array(30 + name.length)
    const local = view(header)
    const checksum = crc32(content)
    const at = entry.record.start - archive.directory
    const flags = records.getUint16(at + 8, true) & 0x0800

    local.setUint32(0, signature.local, true)
    local.setUint16(4, 20, true)
    local.setUint16(6, flags, true)
    local.setUint32(14, checksum, true)
    local.setUint32(18, content.length, true)
    local.setUint32(22, content.length, true)
    local.setUint16(26, name.length, true)
    header.set(name, 30)

    records.setUint16(at + 8, flags, true)
    records.setUint16(at + 10, 0, true)
    records.setUint32(at + 16, checksum, true)
    records.setUint32(at + 20, content.length, true)
    records.setUint32(at + 24, content.length, true)
    records.setUint32(at + 42, offset, true)

    pieces.push(header, content)
    offset += header.length + content.length
  })

  const tail = file.slice(archive.tail)

  view(tail).setUint32(16, offset, true)
  pieces.push(directory, tail)

  const result = new Uint8Array(pieces.reduce((total, piece) => total + piece.length, 0))

  pieces.reduce((at, piece) => {
    result.set(piece, at)

    return at + piece.length
  }, 0)

  return result
}

function crc32(bytes: Uint8Array) {
  let value = 0xffffffff

  for (const byte of bytes) {
    value ^= byte

    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  }

  return (value ^ 0xffffffff) >>> 0
}
