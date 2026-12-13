import { describe, expect, test } from "bun:test"
import { formatKey, parseFormat, parseStyles } from "./sheet-styles"

const styles = (
  cellFormats: string,
  fonts = `<font><sz val="11"/><name val="맑은 고딕"/></font><font><b/><sz val="14"/></font>`,
) =>
  `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
  `<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;₩&quot;#,##0"/></numFmts>` +
  `<fonts count="2">${fonts}</fonts>` +
  `<cellStyleXfs count="2"><xf numFmtId="0" fontId="1"/><xf numFmtId="0" fontId="0"/></cellStyleXfs>` +
  `<cellXfs count="1">${cellFormats}</cellXfs>` +
  `<cellStyles count="1"><cellStyle name="표준" xfId="1" builtinId="0"/></cellStyles></styleSheet>`

/** What the engine's `captureFormat` gives for a cell. */
const captured = (number: unknown, font: object = {}, alignment: object = {}) => ({
  font: { name: "맑은 고딕", size_pt: 11, bold: false, italic: false, ...font },
  numberFormat: number,
  alignment: { h: null, v: null, wrap_text: false, shrink_to_fit: false, ...alignment },
})

function key(value: unknown) {
  const format = parseFormat(value)

  return format ? formatKey(format) : ""
}

describe("parseStyles", () => {
  test("reads the font of the workbook's normal style", () => {
    expect(parseStyles(styles(""))?.font).toEqual({ family: "맑은 고딕", size: 11, bold: false, italic: false })
  })

  test("reads elements with a prefix", () => {
    const xml = styles("").replace(/<(\/?)(?=\w)/g, "<$1x:")

    expect(parseStyles(xml)?.font.family).toBe("맑은 고딕")
  })

  test("gives nothing when the font has no name", () => {
    expect(parseStyles(styles("", `<font><b/></font><font><sz val="11"/></font>`))).toBeUndefined()
    expect(parseStyles("")).toBeUndefined()
  })

  test("tells the formats that turn their text, as the engine gives them", () => {
    const turned = parseStyles(
      styles(
        `<xf numFmtId="3" fontId="0"/>` +
          `<xf numFmtId="164" fontId="0"><alignment textRotation="90"/></xf>` +
          `<xf numFmtId="3" fontId="1"><alignment horizontal="center" textRotation="255" wrapText="1"/></xf>` +
          `<xf numFmtId="4" fontId="0"><alignment textRotation="0"/></xf>`,
      ),
    )?.turned

    expect(turned?.size).toBe(2)
    expect(turned?.has(key(captured({ kind: "custom", pattern: `"₩"#,##0` })))).toBe(true)

    expect(
      turned?.has(
        key(
          captured(
            { kind: "builtin", id: 3 },
            { name: null, size_pt: 14, bold: true },
            { h: "Center", wrap_text: true },
          ),
        ),
      ),
    ).toBe(true)

    expect(turned?.has(key(captured({ kind: "builtin", id: 3 })))).toBe(false)
    expect(turned?.has(key(captured({ kind: "builtin", id: 4 })))).toBe(false)
  })
})

describe("parseFormat", () => {
  test("gives nothing for what is not a format", () => {
    expect(parseFormat(undefined)).toBeUndefined()
    expect(parseFormat({ font: {}, alignment: {}, numberFormat: {} })).toBeUndefined()
  })
})
