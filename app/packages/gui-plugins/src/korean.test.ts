import { expect, test } from "bun:test"
import { readdirSync } from "node:fs"

// MoruDesk: Korean is the language most people use it in, and a key a plugin's Korean lacks shows in English.
test("every built-in's Korean has every English message, with the same placeholders", async () => {
  const placeholders = (text: string) => [...new Set(text.match(/{{\s*\w+\s*}}/g))].sort().join()
  const files = readdirSync(import.meta.dirname, { recursive: true, encoding: "utf8" })
  const plugins = files
    .filter((file) => /^[^/\\]+[/\\]i18n[/\\]en\.ts$/.test(file))
    .map((file) => file.split(/[/\\]/)[0])

  expect(plugins).toContain("browser")

  const missing = await Promise.all(
    plugins.map(async (plugin) => {
      const en: Record<string, string> = (await import(`./${plugin}/i18n/en`)).default
      const ko: Record<string, string> = (await import(`./${plugin}/i18n/ko`)).default

      return Object.keys(en)
        .filter((key) => ko[key] === undefined || placeholders(ko[key]) !== placeholders(en[key]))
        .map((key) => `${plugin}: ${key}`)
    }),
  )

  expect(missing.flat()).toEqual([])
})
