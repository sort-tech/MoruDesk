import { describe, expect, test } from "bun:test"
import { findGateway, findMedia, normalizeBaseURL } from "./gateway-model"

describe("MultiCode gateway settings", () => {
  test("normalizes addresses to the /v1 route", () => {
    expect(normalizeBaseURL("192.168.0.3:4000")).toBe("http://192.168.0.3:4000/v1")
    expect(normalizeBaseURL("http://192.168.0.3:4000/")).toBe("http://192.168.0.3:4000/v1")
    expect(normalizeBaseURL("https://gw.example/v1")).toBe("https://gw.example/v1")
    expect(normalizeBaseURL("  ")).toBeUndefined()
    expect(normalizeBaseURL("http://")).toBeUndefined()
  })

  test("finds the LiteLLM provider in global documents only", () => {
    const entries = [
      { type: "document", info: { providers: { litellm: { name: "LiteLLM", settings: { baseURL: "http://a/v1" } } } } },
      { type: "directory", path: "/project" },
      { type: "document", info: { providers: { litellm: { settings: { baseURL: "http://project/v1" } } } } },
    ] as never
    expect(findGateway(entries)).toEqual({ providerID: "litellm", baseURL: "http://a/v1", hasKey: false })
    expect(findGateway([] as never)).toBeUndefined()
  })

  test("says a key is there when the config gives one, such as install.cmd's {env:LITELLM_API_KEY}", () => {
    const entries = [
      { type: "document", info: { providers: { litellm: { settings: { baseURL: "http://a/v1", apiKey: "sk-x" } } } } },
    ] as never
    expect(findGateway(entries)?.hasKey).toBe(true)
    const empty = [{ type: "document", info: { providers: { litellm: { settings: { apiKey: "" } } } } }] as never
    expect(findGateway(empty)?.hasKey).toBe(false)
  })

  test("leaves unknown media model names empty instead of another site's names", () => {
    const media = (environment: Record<string, string>) =>
      findMedia([
        { type: "document", info: { mcp: { servers: { media: { type: "local", command: ["x"], environment } } } } },
      ] as never)
    expect(media({})).toEqual({ image: "", video: "", speech: "", voice: "F1", hasKey: false })
    expect(media({ LITELLM_IMAGE_MODEL: "gb-image", LITELLM_API_KEY: "sk-x" })).toMatchObject({
      image: "gb-image",
      hasKey: true,
    })
  })
})
