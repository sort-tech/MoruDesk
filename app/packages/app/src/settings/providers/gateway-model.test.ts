import { describe, expect, test } from "bun:test"
import { findGateway, normalizeBaseURL } from "./gateway-model"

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
    expect(findGateway(entries)).toEqual({ providerID: "litellm", baseURL: "http://a/v1" })
    expect(findGateway([] as never)).toBeUndefined()
  })
})
