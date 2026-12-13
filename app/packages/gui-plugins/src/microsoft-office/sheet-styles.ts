// MultiCode: what a workbook's styles say that the engine does not: the font its columns are measured in, and which
// cells turn their text. Both decide whether Excel shows a number whole, which `sheet-numbers.ts` has to know.

/** A font as the styles name it; what they leave out is undefined. */
export type SheetFont = {
  readonly family: string | undefined
  /** In points. */
  readonly size: number | undefined
  readonly bold: boolean
  readonly italic: boolean
}

/** A cell's format, as far as it tells one cell from another here. */
export type SheetFormat = {
  readonly font: SheetFont
  /** The number format's built-in id, or its pattern. */
  readonly number: string
  readonly align: string | undefined
  readonly wrap: boolean
  readonly shrink: boolean
}

export type SheetStyles = {
  /** The workbook's own font: Excel counts a column's width in its digits. */
  readonly font: SheetFont
  /** The formats whose text is turned, as `formatKey` writes them. */
  readonly turned: ReadonlySet<string>
}

/** The styles of `xl/styles.xml`; undefined when they do not name the workbook's font. */
export function parseStyles(xml: string): SheetStyles | undefined {
  const fonts = children(section(xml, "fonts"), "font").map(parseFont)
  const normal = /<(?:[\w.-]+:)?cellStyle\b[^>]*\bbuiltinId="0"[^>]*>/.exec(section(xml, "cellStyles"))?.[0] ?? ""
  const base = children(section(xml, "cellStyleXfs"), "xf")[Number(attribute(normal, "xfId") ?? 0)]
  const font = fonts[Number(attribute(base ?? "", "fontId") ?? 0)]

  if (!font?.family || !font.size) return undefined

  const patterns = new Map(
    children(section(xml, "numFmts"), "numFmt").map((format) => [
      attribute(format, "numFmtId"),
      unescape(attribute(format, "formatCode") ?? ""),
    ]),
  )

  const turned = children(section(xml, "cellXfs"), "xf").flatMap((format) => {
    if (Number(attribute(format, "textRotation") ?? 0) === 0) return []

    const id = attribute(format, "numFmtId") ?? "0"

    return formatKey({
      font: fonts[Number(attribute(format, "fontId") ?? 0)] ?? font,
      number: patterns.get(id) ?? id,
      align: attribute(format, "horizontal"),
      wrap: isOn(attribute(format, "wrapText")),
      shrink: isOn(attribute(format, "shrinkToFit")),
    })
  })

  return { font, turned: new Set(turned) }
}

/** The same text for formats that look the same here. */
export function formatKey(format: SheetFormat) {
  const { family, size, bold, italic } = format.font
  // "general" is how a cell without an alignment may say so.
  const align = format.align?.toLowerCase() ?? "general"

  return JSON.stringify([family, size, bold, italic, format.number, align, format.wrap, format.shrink])
}

/** A cell's format as the engine's `captureFormat` gives it; undefined when it is not what this knows. */
export function parseFormat(value: unknown): SheetFormat | undefined {
  const format = record(value)
  const font = record(format?.font)
  const number = record(format?.numberFormat)
  const alignment = record(format?.alignment)
  const code = number?.pattern ?? number?.id

  if (!font || !alignment || (typeof code !== "string" && typeof code !== "number")) return undefined

  return {
    font: {
      family: typeof font.name === "string" ? font.name : undefined,
      size: typeof font.size_pt === "number" ? font.size_pt : undefined,
      bold: font.bold === true,
      italic: font.italic === true,
    },
    number: String(code),
    align: typeof alignment.h === "string" ? alignment.h : undefined,
    wrap: alignment.wrap_text === true,
    shrink: alignment.shrink_to_fit === true,
  }
}

function record(value: unknown) {
  // SAFETY: an object's members can be read by name; each is checked where it is used.
  return typeof value === "object" && value !== null ? (value as Readonly<Record<string, unknown>>) : undefined
}

function parseFont(xml: string): SheetFont {
  const value = (name: string) => {
    const tag = new RegExp(`<(?:[\\w.-]+:)?${name}(?:\\s[^>]*)?/?>`).exec(xml)?.[0]

    return tag === undefined ? undefined : (attribute(tag, "val") ?? "1")
  }

  const size = Number(value("sz"))

  return {
    family: unescape(value("name") ?? "") || undefined,
    size: size > 0 ? size : undefined,
    bold: isOn(value("b")),
    italic: isOn(value("i")),
  }
}

/** What an element holds; empty when there is none. */
function section(xml: string, name: string) {
  return new RegExp(`<((?:[\\w.-]+:)?)${name}(?:\\s[^>]*)?>([\\s\\S]*?)</\\1${name}>`).exec(xml)?.[2] ?? ""
}

/** The elements of one name, each whole. */
function children(xml: string, name: string) {
  const element = new RegExp(`<((?:[\\w.-]+:)?)${name}(?:\\s[^>]*)?(?:/>|(?<!/)>[\\s\\S]*?</\\1${name}>)`, "g")

  return [...xml.matchAll(element)].map((match) => match[0])
}

function attribute(xml: string, name: string) {
  return new RegExp(`\\s${name}="([^"]*)"`).exec(xml)?.[1]
}

function isOn(value: string | undefined) {
  return value === "1" || value === "true"
}

function unescape(text: string) {
  return text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&")
}
