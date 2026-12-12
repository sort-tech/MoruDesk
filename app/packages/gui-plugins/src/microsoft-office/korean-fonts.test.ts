import { afterEach, expect, test } from "bun:test"
import { koreanFonts, pickKoreanFaces, type LocalFont } from "./korean-fonts"

const font = (postscriptName: string): LocalFont => ({
  postscriptName,
  blob: () => Promise.resolve(new Blob([postscriptName])),
})

afterEach(() => {
  Object.assign(globalThis, { queryLocalFonts: undefined })
})

test("prefers Malgun Gothic, then the Mac's own face", () => {
  const fonts = ["NanumGothic", "AppleSDGothicNeo-Bold", "AppleSDGothicNeo-Regular", "MalgunGothic", "MalgunGothicBold"]
  const picked = pickKoreanFaces(fonts.map(font))

  expect(picked?.regular?.postscriptName).toBe("MalgunGothic")
  expect(picked?.bold?.postscriptName).toBe("MalgunGothicBold")
  expect(pickKoreanFaces(fonts.slice(0, 3).map(font))?.regular?.postscriptName).toBe("AppleSDGothicNeo-Regular")
})

test("takes a family with a bold face over a better one without", () => {
  const picked = pickKoreanFaces([font("MalgunGothic"), font("NanumGothic"), font("NanumGothicBold")])

  expect(picked?.regular?.postscriptName).toBe("NanumGothic")
  expect(pickKoreanFaces([font("MalgunGothic"), font("NanumGothic")])?.regular?.postscriptName).toBe("MalgunGothic")
})

test("skips a family with a bold face only, and finds none among Latin fonts", () => {
  expect(pickKoreanFaces([font("MalgunGothicBold"), font("NanumGothic")])?.regular?.postscriptName).toBe("NanumGothic")
  expect(pickKoreanFaces([font("Arial")])).toBeUndefined()
})

test("opens without Korean faces where fonts cannot be read, and asks again next time", async () => {
  expect(await koreanFonts()).toBeUndefined()

  Object.assign(globalThis, { queryLocalFonts: () => Promise.reject(new Error("denied")) })
  expect(await koreanFonts()).toBeUndefined()

  Object.assign(globalThis, { queryLocalFonts: () => Promise.resolve([font("MalgunGothic")]) })
  const fonts = await koreanFonts()

  expect(await fonts?.regular.text()).toBe("MalgunGothic")
  expect(fonts?.bold).toBeUndefined()
})
