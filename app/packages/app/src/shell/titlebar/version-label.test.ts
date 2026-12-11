import { describe, expect, test } from "bun:test"
import { versionLabel } from "./version-label"

describe("versionLabel", () => {
  test("a release shows its version", () => {
    expect(versionLabel("1.0.4", "개발")).toBe("MoruDesk v1.0.4")
  })

  test("a source build reads as development", () => {
    expect(versionLabel("2.0.0-local-1796946844294", "개발")).toBe("MoruDesk (개발)")
  })
})
