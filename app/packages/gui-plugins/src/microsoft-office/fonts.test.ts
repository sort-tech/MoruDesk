import { describe, expect, test } from "bun:test"
import { boldHangul, loadFace, presentationFace, wordFonts } from "./fonts"

// East Asian families the font package maps to its CJK add-on, which the app does not ship: by name, by alias, and as
// weight variants that resolve through their base family.
const eastAsian = [
  "Microsoft YaHei",
  "DengXian",
  "等线",
  "等线 Light",
  "Microsoft YaHei Light",
  "Yu Gothic Medium",
  "Malgun Gothic Semilight",
  "MS Mincho",
]

describe("presentationFace", () => {
  test("draws East Asian families with a face the app ships", async () => {
    const faces = eastAsian.map((family) => presentationFace(family, false, false))

    expect(faces.map((face) => face.script)).toEqual(eastAsian.map(() => undefined))

    const bytes = await Promise.all(faces.map(loadFace))

    expect(bytes.every((buffer) => buffer.byteLength > 0)).toBe(true)
  })

  test("keeps a serif East Asian family serif when only its weight variant is named", () => {
    expect(presentationFace("Yu Mincho Light", false, false).family).toBe("Liberation Serif")
    expect(presentationFace("Yu Gothic Light", false, false).family).toBe("Carlito")
  })

  test("still resolves Latin families to their metric-compatible faces", () => {
    expect(presentationFace("Calibri", true, false)).toMatchObject({ family: "Carlito", weight: 700 })
    expect(presentationFace("Calibri Light", false, false).family).toBe("Carlito")
    expect(presentationFace("Arial", false, true)).toMatchObject({ family: "Liberation Sans", style: "italic" })
  })
})

describe("wordFonts", () => {
  test("offers no metric-compatible face for an East Asian family, so Word's fallback measures it", () => {
    const fonts = wordFonts()

    expect(eastAsian.map((family) => fonts.resolve(family, false, false))).toEqual(eastAsian.map(() => undefined))
    expect(eastAsian.map((family) => fonts.resolveFamily?.(family, false, false))).toEqual(
      eastAsian.map(() => undefined),
    )
    expect(fonts.resolveScriptFallback?.("cjk-sc", false, false)).toBeUndefined()
  })

  test("loads a last-resort face for every East Asian weight variant", async () => {
    const fonts = wordFonts()

    const bytes = await Promise.all(
      eastAsian.map((family) => fonts.resolveLastResort?.(family, false, false, "word")?.()),
    )

    expect(bytes.map((buffer) => (buffer?.byteLength ?? 0) > 0)).toEqual(eastAsian.map(() => true))
  })

  test("still loads metric-compatible faces for Latin families", async () => {
    const bytes = await wordFonts().resolve("Times New Roman", false, false)?.()

    expect(bytes?.byteLength).toBeGreaterThan(0)
  })
})

describe("wordFonts with the computer's Korean faces", () => {
  const korean = { regular: new Blob(["regular"]), bold: new Blob(["bold"]) }

  const read = async (load: (() => Promise<ArrayBuffer>) | undefined) =>
    load && new TextDecoder().decode(await load())

  test("draws Korean families with them, at their weight", async () => {
    const fonts = wordFonts(korean)

    for (const family of ["맑은 고딕", "Malgun Gothic", "바탕", "굴림"]) {
      expect(await read(fonts.resolve(family, false, false))).toBe("regular")
      expect(await read(fonts.resolve(family, true, false))).toBe("bold")
    }

    expect(await read(fonts.resolveLastResort?.("Malgun Gothic Semilight", false, false, "word"))).toBe("regular")
  })

  test("falls back to them for Hangul and Hanja in any other family", async () => {
    const fonts = wordFonts(korean)

    expect(await read(fonts.resolveScriptFallback?.("cjk-kr", false, false))).toBe("regular")
    expect(await read(fonts.resolveScriptFallback?.("cjk-sc", false, false))).toBe("regular")
    expect(fonts.resolve("Microsoft YaHei", false, false)).toBeUndefined()
  })

  test("uses the regular face for bold where there is no bold one", async () => {
    const fonts = wordFonts({ regular: korean.regular, bold: undefined })

    expect(await read(fonts.resolve("Malgun Gothic", true, false))).toBe("regular")
  })

  test("reads a face once, so the engine registers one copy", async () => {
    const fonts = wordFonts(korean)

    expect(await fonts.resolve("바탕", false, false)?.()).toBe(
      await fonts.resolveScriptFallback?.("cjk-kr", false, false)?.(),
    )
  })
})

describe("boldHangul", () => {
  const calibri = { key: "calibri|1|0", family: "Calibri", bold: true, italic: false }

  test("puts the bold Korean face after a bold family that has no Hangul", () => {
    const hangul = boldHangul([
      { ...calibri, scripts: ["cjk-kr", "arabic"] },
      { ...calibri, key: "calibri|0|0", bold: false, scripts: ["cjk-kr"] },
    ])

    expect(hangul.requirements.map((item) => [item.key, "scripts" in item ? item.scripts : undefined])).toEqual([
      ["calibri|1|0", ["arabic"]],
      ["calibri|0|0", ["cjk-kr"]],
      ["malgun gothic|1|0", undefined],
    ])
    expect(hangul.chains({ "calibri|1|0": [1, 2], "calibri|0|0": [3, 4], "malgun gothic|1|0": [5, 2] })).toEqual({
      "calibri|1|0": [1, 2, 5],
      "calibri|0|0": [3, 4],
      "malgun gothic|1|0": [5, 2],
    })
  })

  test("leaves a document without bold Hangul alone", () => {
    expect(boldHangul([calibri]).requirements).toEqual([calibri])
  })
})
