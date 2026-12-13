import { describe, expect, test } from "bun:test"
import { crc32, deflateRawSync } from "node:zlib"
import { fillChart, fillCharts, parseReference, type ChartCell, type ReadChartCells } from "./sheet-charts"

const label = (text: string): ChartCell => ({ kind: "text", number: undefined, text })
const amount = (value: number, text = String(value)): ChartCell => ({ kind: "number", number: value, text })
const blank: ChartCell = { kind: "empty", number: undefined, text: "" }
const failed: ChartCell = { kind: "other", number: undefined, text: "#N/A" }

/** The sheet the charts below name: a header, then two regions with their amounts. */
const read: ReadChartCells = (sheet, range) => {
  if (sheet !== "매출 & 합계") return undefined

  const columns = [
    [label("지역"), label("서울 <본사>"), label("부산")],
    [label("금액"), amount(1200.5, "1,201"), amount(300)],
  ]

  return columns[range.left]?.slice(range.top, range.bottom + 1)
}

// What openpyxl writes: addresses alone, with the categories called numbers.
const series =
  `<barChart><ser><tx><strRef><f>'매출 &amp; 합계'!B1</f></strRef></tx>` +
  `<cat><numRef><f>'매출 &amp; 합계'!$A$2:$A$3</f></numRef></cat>` +
  `<val><numRef><f>'매출 &amp; 합계'!$B$2:$B$3</f></numRef></val></ser></barChart>`

const filledSeries =
  `<barChart><ser><tx><strRef><f>'매출 &amp; 합계'!B1</f><strCache><ptCount val="1"/><pt idx="0"><v>금액</v></pt></strCache></strRef></tx>` +
  `<cat><strLit><ptCount val="2"/><pt idx="0"><v>서울 &lt;본사&gt;</v></pt><pt idx="1"><v>부산</v></pt></strLit></cat>` +
  `<val><numRef><f>'매출 &amp; 합계'!$B$2:$B$3</f><numCache><formatCode>General</formatCode><ptCount val="2"/>` +
  `<pt idx="0"><v>1200.5</v></pt><pt idx="1"><v>300</v></pt></numCache></numRef></val></ser></barChart>`

/** A chart of one series: its labels in column A and its numbers in column B. */
function chart(type = "barChart", extra = "", values = "S!$B$2:$B$4") {
  return (
    `<${type}>${extra}<ser><cat><numRef><f>S!$A$2:$A$4</f></numRef></cat>` +
    `<val><numRef><f>${values}</f></numRef></val></ser></${type}>`
  )
}

/** Whether a chart fills from three labels and these numbers. */
function fills(xml: string, values: readonly ChartCell[], labels: readonly ChartCell[] = ["a", "b", "c"].map(label)) {
  return fillChart(xml, (_, range) => (range.left === 0 ? labels : values)) !== xml
}

const numbers = [amount(1), amount(2), amount(3)]

describe("fillChart", () => {
  test("copies the names, the labels and the numbers of a chart that has only their addresses", () => {
    expect(fillChart(series, read)).toBe(filledSeries)
  })

  test("leaves a chart that holds any copy of its own", () => {
    expect(fillChart(filledSeries, () => [amount(1), amount(2)])).toBe(filledSeries)
    expect(
      fills(chart("barChart", `<tx><strRef><f>S!B1</f><strCache><pt idx="0"/></strCache></strRef></tx>`), numbers),
    ).toBe(false)
  })

  test("keeps the prefix of the chart's elements, and fills an empty copy", () => {
    const xml = `<c:pieChart><c:val><c:numRef><c:f>S!A1</c:f><c:numCache><c:ptCount val="0"/></c:numCache></c:numRef></c:val></c:pieChart>`

    expect(fillChart(xml, () => [amount(7)])).toBe(
      `<c:pieChart><c:val><c:numRef><c:f>S!A1</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="1"/>` +
        `<c:pt idx="0"><c:v>7</c:v></c:pt></c:numCache></c:numRef></c:val></c:pieChart>`,
    )
  })

  test("labels dates and years as the sheet shows them", () => {
    const dates = [amount(46054, "2026-02"), amount(46082, "2026-03"), amount(46113, "2026-04")]

    expect(fillChart(chart(), (_, range) => (range.left === 0 ? dates : numbers))).toContain(
      `<cat><strLit><ptCount val="3"/><pt idx="0"><v>2026-02</v></pt>`,
    )
  })

  test("leaves charts the engine does not draw as Excel does", () => {
    expect(
      ["barChart", "lineChart", "areaChart", "pieChart", "doughnutChart"].every((type) => fills(chart(type), numbers)),
    ).toBe(true)
    expect(
      ["surfaceChart", "stockChart", "ofPieChart", "radarChart", "bar3DChart", "scatterChart"].some((type) =>
        fills(chart(type), numbers),
      ),
    ).toBe(false)
    expect(fills(chart() + chart("lineChart"), numbers)).toBe(false)
    expect(fills(chart() + "<dateAx></dateAx>", numbers)).toBe(false)
    expect(fills(chart("barChart", `<grouping val="percentStacked"/>`), numbers)).toBe(false)
  })

  test("leaves a chart with cells Excel treats in a way of its own", () => {
    expect(fills(chart(), [amount(1), label("없음"), amount(3)])).toBe(false)
    expect(fills(chart(), [amount(1), failed, amount(3)])).toBe(false)
    expect(fills(chart(), [blank, blank, blank])).toBe(false)
    expect(fills(chart("pieChart"), [amount(1), amount(-2), amount(3)])).toBe(false)
    // A missing bar is no bar, but a line may break or bridge the gap.
    expect(fills(chart(), [amount(1), blank, amount(3)])).toBe(true)
    expect(fills(chart("lineChart"), [amount(1), blank, amount(3)])).toBe(false)
  })

  test("leaves the whole chart when one reference is in doubt", () => {
    // Hidden cells, a missing sheet, a block of cells, a name, and labels that do not pair with the numbers.
    expect(fillChart(series, (sheet, range) => (range.left === 0 ? undefined : read(sheet, range)))).toBe(series)
    expect(fills(chart("barChart", "", "S!$B$2:$C$4"), numbers)).toBe(false)
    expect(fills(chart("barChart", "", "Amounts"), numbers)).toBe(false)
    expect(fills(chart(), [...numbers, amount(4)])).toBe(false)
  })
})

describe("parseReference", () => {
  test("reads a plain and a quoted sheet name", () => {
    expect(parseReference("Sheet1!$B$2:$B$6")).toEqual({
      sheet: "Sheet1",
      range: { top: 1, left: 1, bottom: 5, right: 1 },
    })
    expect(parseReference("'김''s, 1분기!'!A1")?.sheet).toBe("김's, 1분기!")
  })

  test("refuses names, several ranges and more cells than a chart draws", () => {
    expect(parseReference("Amounts")).toBeUndefined()
    expect(parseReference("(S!A1:A2,S!C1:C2)")).toBeUndefined()
    expect(parseReference("S!A1:B1048576")).toBeUndefined()
  })
})

describe("fillCharts", () => {
  test("replaces only the charts that need it, packed or not", async () => {
    const files = {
      "[Content_Types].xml": "<Types/>",
      "xl/charts/chart1.xml": series,
      "xl/charts/chart2.xml": filledSeries,
      "xl/worksheets/sheet1.xml": "<worksheet/>",
    }

    for (const packed of [true, false]) {
      const filled = await fillCharts(zip(files, packed), read)

      expect(filled && (await unzip(filled))).toEqual({ ...files, "xl/charts/chart1.xml": filledSeries })
    }
  })

  test("changes nothing when no chart needs it or the file is no archive", async () => {
    expect(await fillCharts(zip({ "xl/charts/chart1.xml": filledSeries }, true), read)).toBeUndefined()
    expect(await fillCharts(zip({ "xl/workbook.xml": series }, true), read)).toBeUndefined()
    expect(await fillCharts(new TextEncoder().encode("not an archive, only text that is long enough"), read)).toBe(
      undefined,
    )
  })
})

function zip(files: Readonly<Record<string, string>>, packed: boolean) {
  const locals: Buffer[] = []
  const records: Buffer[] = []
  let offset = 0

  for (const [path, text] of Object.entries(files)) {
    const name = Buffer.from(path)
    const data = Buffer.from(text)
    const body = packed ? deflateRawSync(data) : data
    const shared = Buffer.alloc(26)

    shared.writeUInt16LE(20, 0)
    shared.writeUInt16LE(0x0800, 2)
    shared.writeUInt16LE(packed ? 8 : 0, 4)
    shared.writeUInt32LE(crc32(data), 10)
    shared.writeUInt32LE(body.length, 14)
    shared.writeUInt32LE(data.length, 18)
    shared.writeUInt16LE(name.length, 22)

    const record = Buffer.alloc(46)

    record.write("PK\x01\x02", 0, "latin1")
    record.writeUInt16LE(20, 4)
    shared.copy(record, 6)
    record.writeUInt32LE(offset, 42)
    locals.push(Buffer.from("PK\x03\x04", "latin1"), shared, name, body)
    records.push(record, name)
    offset += 30 + name.length + body.length
  }

  const directory = Buffer.concat(records)
  const tail = Buffer.alloc(22)

  tail.write("PK\x05\x06", 0, "latin1")
  tail.writeUInt16LE(Object.keys(files).length, 8)
  tail.writeUInt16LE(Object.keys(files).length, 10)
  tail.writeUInt32LE(directory.length, 12)
  tail.writeUInt32LE(offset, 16)

  return new Uint8Array(Buffer.concat([...locals, directory, tail]))
}

/** Reads the archive back through its directory, and checks each entry's checksum. */
async function unzip(bytes: Uint8Array<ArrayBuffer>) {
  const file = Buffer.from(bytes)
  const tail = file.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"))
  const files: Record<string, string> = {}
  let at = file.readUInt32LE(tail + 16)

  for (let index = 0; index < file.readUInt16LE(tail + 10); index++) {
    const length = file.readUInt16LE(at + 28)
    const name = file.toString("utf8", at + 46, at + 46 + length)
    const start = file.readUInt32LE(at + 42) + 30 + length
    const body = bytes.slice(start, start + file.readUInt32LE(at + 20))

    const text = file.readUInt16LE(at + 10)
      ? await new Response(new Blob([body]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text()
      : new TextDecoder().decode(body)

    expect(crc32(text)).toBe(file.readUInt32LE(at + 16))
    files[name] = text
    at += 46 + length
  }

  expect(at).toBe(tail)

  return files
}
