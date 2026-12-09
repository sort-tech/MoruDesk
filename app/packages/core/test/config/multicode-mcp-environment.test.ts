import { describe, expect, test } from "bun:test"
import { applyMcpEnvironmentPatch } from "../../src/config"

describe("MultiCode MCP environment patch", () => {
  test("sets and clears variables on a V1 server", () => {
    const text = JSON.stringify({ mcp: { media: { type: "local", command: ["x"], environment: { A: "1", B: "2" } } } })
    const next = JSON.parse(applyMcpEnvironmentPatch(text, { server: "media", environment: { A: "9", B: null, C: "3" } }))
    expect(next.mcp.media.environment).toEqual({ A: "9", C: "3" })
    expect(next.mcp.media.command).toEqual(["x"])
  })

  test("sets variables on a native server", () => {
    const text = JSON.stringify({ mcp: { servers: { media: { type: "local", command: ["x"] } } } })
    const next = JSON.parse(applyMcpEnvironmentPatch(text, { server: "media", environment: { A: "1" } }))
    expect(next.mcp.servers.media.environment).toEqual({ A: "1" })
  })

  test("leaves the file alone when the server is missing", () => {
    const text = JSON.stringify({ provider: {} })
    expect(applyMcpEnvironmentPatch(text, { server: "media", environment: { A: "1" } })).toBe(text)
  })
})
