// MultiCode: the app ships no Korean face (see `fonts-cjk.ts`), so the Word preview draws Hangul with the computer's own:
// Malgun Gothic on every Windows PC, Apple SD Gothic Neo on a Mac. Its bytes never leave the machine.

/** The computer's Korean faces, as files the document worker reads only when a document needs them. */
export type KoreanFonts = { readonly regular: Blob; readonly bold: Blob | undefined }

/** What the Local Font Access API lists, which TypeScript's DOM library does not declare. */
export type LocalFont = { readonly postscriptName: string; readonly blob: () => Promise<Blob> }

type QueryLocalFonts = (options: { readonly postscriptNames: readonly string[] }) => Promise<readonly LocalFont[]>

// Best first. PostScript names stay the same whatever language the system names its fonts in.
const families = [
  { regular: ["MalgunGothic", "MalgunGothicRegular", "MalgunGothic-Regular"], bold: ["MalgunGothicBold", "MalgunGothic-Bold"] },
  { regular: ["AppleSDGothicNeo-Regular"], bold: ["AppleSDGothicNeo-Bold"] },
  { regular: ["NotoSansCJKkr-Regular", "NotoSansKR-Regular"], bold: ["NotoSansCJKkr-Bold", "NotoSansKR-Bold"] },
  { regular: ["NanumGothic"], bold: ["NanumGothicBold"] },
]

/** The first Korean family among the fonts with a regular and a bold face, else the first with a regular one. */
export function pickKoreanFaces(fonts: readonly LocalFont[]) {
  const named = (names: readonly string[]) => fonts.find((font) => names.includes(font.postscriptName))

  const found = families
    .map((family) => ({ regular: named(family.regular), bold: named(family.bold) }))
    .filter((family) => family.regular !== undefined)

  return found.find((family) => family.bold !== undefined) ?? found[0]
}

type Listed = { faces: Promise<ReturnType<typeof pickKoreanFaces>> | undefined }

const listed: Listed = { faces: undefined }

/**
 * The computer's Korean faces, or undefined where there are none or the page may not read them: a document still opens,
 * with boxes for Hangul. The list of fonts is read once per window, since it takes longer than the faces themselves.
 */
export async function koreanFonts(): Promise<KoreanFonts | undefined> {
  // SAFETY: the API is Chromium's alone and may be missing, which the type says and the next line checks.
  const query = (globalThis as { queryLocalFonts?: QueryLocalFonts }).queryLocalFonts

  if (!query) return undefined

  listed.faces ??= query({ postscriptNames: families.flatMap((family) => [...family.regular, ...family.bold]) }).then(
    pickKoreanFaces,
  )

  try {
    const faces = await listed.faces
    const regular = await faces?.regular?.blob()

    return regular && { regular, bold: await faces?.bold?.blob() }
  } catch {
    // Asked again for the next document.
    listed.faces = undefined

    return undefined
  }
}
