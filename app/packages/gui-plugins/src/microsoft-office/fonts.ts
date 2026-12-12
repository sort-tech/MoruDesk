import type { BundledFontProvider } from "@betteroffice/docx/layout"
import {
  loadBundledFontBytes,
  resolveBundledFamilyFace,
  resolveLastResortFace,
  resolveMetricCompatFace,
  resolveScriptFallbackFace,
  type BundledFontFace,
  type BundledFontScript,
} from "@betteroffice/fonts"
import type { KoreanFonts } from "./korean-fonts"

// Every face loads from the app's own files, so no font request leaves the machine. The Chinese, Japanese and Korean
// faces are an add-on the app does not ship (see `fonts-cjk.ts`), yet the font package still maps East Asian families
// such as Microsoft YaHei or Yu Gothic Medium to them, so every lookup passes through `shippedFace`.
function shipped(script: BundledFontScript) {
  return !script.startsWith("cjk-")
}

/**
 * The faces Word substitutes for a document's fonts: metric-compatible ones first, then Word's own fallbacks. The
 * computer's Korean faces, when it has any, stand in for the ones the app does not ship.
 */
export function wordFonts(korean?: KoreanFonts): BundledFontProvider {
  const loader = (face: BundledFontFace | undefined) => (face ? () => loadFace(face) : undefined)
  const hangul = koreanLoader(korean)

  // A Korean family, such as Batang or Malgun Gothic Semilight, draws its Latin letters with the Korean face too.
  const named = (face: BundledFontFace | undefined, bold: boolean) =>
    face?.script === "cjk-kr" ? hangul(bold) : loader(shippedFace(face))

  return {
    resolve: (family, bold, italic) => named(resolveMetricCompatFace(family, bold, italic), bold),
    resolveFamily: (family, bold, italic) => named(resolveBundledFamilyFace(family, bold, italic), bold),
    // Hanja on their own count as Chinese, and the Korean face has them as well.
    resolveScriptFallback: (script, bold, italic) =>
      shipped(script) ? loader(scriptFace(script, bold, italic)) : hangul(bold),
    resolveLastResort: (family, bold, italic) =>
      named(resolveLastResortFace(family, bold, italic, "word"), bold) ??
      (() => loadFace(lastResortFace(family, bold, italic, "word"))),
  }
}

type Read = { value: Promise<ArrayBuffer> | undefined }

/** Loads the computer's Korean face. Each file is read once, so the engine, which knows a face by its buffer, holds one. */
function koreanLoader(korean: KoreanFonts | undefined) {
  const read = (file: Blob) => {
    const bytes: Read = { value: undefined }

    return () => (bytes.value ??= file.arrayBuffer())
  }

  const regular = korean && read(korean.regular)
  const bold = korean?.bold ? read(korean.bold) : regular

  return (heavy: boolean) => (heavy ? bold : regular)
}

type FontRequirement = {
  readonly key: string
  readonly family: string
  readonly bold: boolean
  readonly italic: boolean
  readonly scripts?: BundledFontScript[] | undefined
}

/**
 * Bold Hangul in a family without any, such as Calibri. The engine's script fallback knows no weight and would draw it
 * regular, so the bold Korean face goes ahead of the fallback in those families' chains.
 */
export function boldHangul(required: readonly FontRequirement[]) {
  const face = { key: "malgun gothic|1|0", family: "Malgun Gothic", bold: true, italic: false }

  const lacking = required.filter(
    (requirement) => requirement.bold && requirement.scripts?.some((script) => !shipped(script)),
  )

  if (lacking.length === 0) return { requirements: [...required], chains: (chains: FontChains) => chains }

  const keys = new Set(lacking.map((requirement) => requirement.key))

  const regular = (requirement: FontRequirement) =>
    keys.has(requirement.key) ? { ...requirement, scripts: requirement.scripts?.filter(shipped) } : requirement

  return {
    requirements: [
      ...required.map(regular),
      ...(required.some((requirement) => requirement.key === face.key) ? [] : [face]),
    ],
    chains: (chains: FontChains): FontChains =>
      Object.fromEntries(
        Object.entries(chains).map(([key, ids]) => [
          key,
          keys.has(key) ? [...new Set([...ids, ...(chains[face.key] ?? [])])] : ids,
        ]),
      ),
  }
}

type FontChains = Record<string, number[]>

/** The face PowerPoint draws a family with: its metric-compatible or bundled face, else PowerPoint's substitute. */
export function presentationFace(family: string, bold: boolean, italic: boolean): BundledFontFace {
  return (
    shippedFace(resolveMetricCompatFace(family, bold, italic)) ??
    shippedFace(resolveBundledFamilyFace(family, bold, italic)) ??
    lastResortFace(family, bold, italic, "powerpoint")
  )
}

function shippedFace(face: BundledFontFace | undefined) {
  return face && (!face.script || shipped(face.script)) ? face : undefined
}

/**
 * The substitute an application picks for a family it lacks. Only a weight variant of an East Asian family, such as
 * Yu Mincho Light, resolves to a face the app does not ship; its name without the weight still tells serif from sans.
 */
function lastResortFace(family: string, bold: boolean, italic: boolean, office: "word" | "powerpoint") {
  const face = resolveLastResortFace(family, bold, italic, office)

  if (shippedFace(face)) return face

  const base = family
    .trim()
    .split(/[\s-]+/)
    .slice(0, -1)
    .join(" ")

  return (
    shippedFace(resolveLastResortFace(base, bold, italic, office)) ?? resolveLastResortFace("", bold, italic, office)
  )
}

/** The face that covers a script the Latin faces lack, or undefined when the app ships none. */
export function scriptFace(script: BundledFontScript, bold: boolean, italic: boolean) {
  return shipped(script) ? resolveScriptFallbackFace(script, bold, italic) : undefined
}

/**
 * A bundled face's bytes. The font package caches them per worker, so a face loads once per open file; the browser's
 * caches, which every worker shares, serve the files to the next.
 */
export function loadFace(face: BundledFontFace) {
  return loadBundledFontBytes(face)
}
