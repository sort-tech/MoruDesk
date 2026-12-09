import { describe, expect, test } from "bun:test"
import { applyProviderBaseURLPatch } from "../../src/config"

describe("MultiCode provider base URL patch", () => {
  test("edits a V1 provider's options.baseURL", () => {
    const text = `{
  // comment kept
  "provider": { "litellm": { "npm": "@ai-sdk/openai-compatible", "options": { "baseURL": "http://old:4000/v1", "apiKey": "{env:LITELLM_API_KEY}" } } }
}
`
    const next = applyProviderBaseURLPatch(text, { providerID: "litellm", baseURL: "http://new:4000/v1" })
    expect(next).toContain("// comment kept")
    expect(next).toContain('"baseURL": "http://new:4000/v1"')
    expect(next).toContain('"apiKey": "{env:LITELLM_API_KEY}"')
    expect(next).not.toContain("providers")
  })

  test("writes native settings.baseURL when the provider is not in V1 form", () => {
    const next = applyProviderBaseURLPatch("{}\n", { providerID: "litellm", baseURL: "http://new:4000/v1" })
    expect(JSON.parse(next)).toEqual({ providers: { litellm: { settings: { baseURL: "http://new:4000/v1" } } } })
  })
})
