import { describe, expect, test } from "bun:test"
import { previewable, producedFiles } from "./multicode-preview"

const tool = (name: string, input: Record<string, unknown>, out = "") =>
  ({
    type: "tool",
    id: "t",
    name,
    state: { status: "completed", input, content: [{ type: "text", text: out }] },
    time: { created: 1, completed: 2 },
  }) as never

describe("multicode preview", () => {
  test("previewable kinds only", () => {
    expect(["a.html", "b.svg", "c.png", "d.pdf", "e.md", "f.csv", "g.mp3", "h.mp4"].every(previewable)).toBe(true)
    expect(["a.py", "b.ts", "c.json", "d.txt", "e.exe", "f.docx", "noext"].some(previewable)).toBe(false)
  })

  test("write, edit and patch inputs", () => {
    expect(producedFiles(tool("write", { path: "generated/game.html", content: "" }))).toEqual(["generated/game.html"])
    expect(producedFiles(tool("write", { path: "app.py", content: "" }))).toEqual([])
    expect(
      producedFiles(tool("patch", { patchText: "*** Begin Patch\n*** Add File: chart.html\n+x\n*** Update File: a.ts\n*** End Patch" })),
    ).toEqual(["chart.html"])
  })

  test("generated paths printed by scripts and MCP tools", () => {
    expect(producedFiles(tool("shell", { command: "python3 x.py" }, "generated/chart.png\nsaved generated/보고서.docx"))).toEqual([
      "generated/chart.png",
    ])
    expect(producedFiles(tool("media_generate_image", {}, "저장했습니다: /Users/a/proj/generated/image-1.png."))).toEqual([
      "/Users/a/proj/generated/image-1.png",
    ])
    expect(producedFiles(tool("read", { path: "generated/a.png" }, "generated/a.png"))).toEqual([])
  })
})
