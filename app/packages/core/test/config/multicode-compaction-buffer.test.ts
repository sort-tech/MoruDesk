import { describe, expect, test } from "bun:test"
import { applyCompactionBufferPatch } from "../../src/config"

describe("MultiCode compaction buffer patch", () => {
  test("sets the buffer and keeps the other compaction settings and comments", () => {
    const text = '{\n  // mine\n  "compaction": { "auto": true }\n}\n'
    const next = applyCompactionBufferPatch(text, "20%")
    expect(next).toContain("// mine")
    expect(JSON.parse(next.replace("// mine", "")).compaction).toEqual({ auto: true, buffer: "20%" })
  })

  test("replaces the V1 key, so clearing the buffer does not bring it back", () => {
    const text = JSON.stringify({ compaction: { auto: true, reserved: 10_000 } })
    expect(JSON.parse(applyCompactionBufferPatch(text, "20%")).compaction).toEqual({ auto: true, buffer: "20%" })
    expect(JSON.parse(applyCompactionBufferPatch(text, null)).compaction).toEqual({ auto: true })
  })

  test("clearing the only compaction setting removes the section", () => {
    expect(JSON.parse(applyCompactionBufferPatch(JSON.stringify({ compaction: { buffer: "20%" } }), null))).toEqual({})
    expect(applyCompactionBufferPatch("{}\n", null)).toBe("{}\n")
  })
})
