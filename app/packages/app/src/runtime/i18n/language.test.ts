import { describe, expect, test } from "bun:test"
import { DESKTOP_NATIVE_LOCALES } from "./desktop-native"
import { localizedListParts, richTemplateParts } from "./language"

describe("rich translations", () => {
  test("lets the translated phrase position a rich slot", () => {
    const names = { type: "names" }
    expect(richTemplateParts("Written by {{names}}", { names })).toEqual(["Written by ", names])
    expect(richTemplateParts("{{names}} tarafından yazıldı", { names })).toEqual([names, " tarafından yazıldı"])
  })

  test("keeps list elements intact while localizing punctuation", () => {
    const items = [{ id: 1 }, { id: 2 }, { id: 3 }]
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- the check is that no element was stringified
    expect(localizedListParts("en", items).filter((part) => typeof part !== "string")).toEqual(items)
  })
})

describe("dictionaries", () => {
  test("are flat string maps in every locale", async () => {
    const modules = await Promise.all(
      DESKTOP_NATIVE_LOCALES.flatMap((locale) => [
        import(`./${locale}`),
        import(`../../../../ui/src/i18n/${locale}`),
      ]),
    )

    const nested = modules.flatMap((module) =>
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- the check is that no value is nested
      Object.entries<unknown>(module.dict).filter(([, value]) => typeof value !== "string"),
    )

    expect(nested).toEqual([])
  })

  // MoruDesk: Korean is the language most people use it in, and a key it lacks shows in English.
  test("Korean has every English message, with the same placeholders", async () => {
    const pairs = await Promise.all([
      Promise.all([import("./en"), import("./ko")]),
      Promise.all([import("@opencode/ui/i18n/en"), import("@opencode/ui/i18n/ko")]),
    ])

    expect(pairs.flatMap(([en, ko]) => untranslated(en.dict, ko.dict))).toEqual([])
  })
})

function untranslated(en: Record<string, string>, ko: Record<string, string>) {
  const placeholders = (text: string) => [...new Set(text.match(/{{\s*\w+\s*}}/g))].sort().join()

  return Object.keys(en).filter((key) => ko[key] === undefined || placeholders(ko[key]) !== placeholders(en[key]))
}
