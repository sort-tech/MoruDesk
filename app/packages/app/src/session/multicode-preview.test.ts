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

  test("paths with spaces in folders and file names", () => {
    const out = (text: string) => producedFiles(tool("shell", { command: "python3 x.py" }, text))

    expect(out("저장: C:\\Users\\hong\\Documents\\Default Project\\generated\\chart.png")).toEqual([
      "C:\\Users\\hong\\Documents\\Default Project\\generated\\chart.png",
    ])
    expect(out("C:\\Users\\Hong Gildong\\바탕 화면\\매출 분석\\generated\\차트.png 를 만들었습니다")).toEqual([
      "C:\\Users\\Hong Gildong\\바탕 화면\\매출 분석\\generated\\차트.png",
    ])
    expect(out("saved /Users/yan/My Project/generated/out.mp4.")).toEqual(["/Users/yan/My Project/generated/out.mp4"])
    expect(out("generated\\매출 차트.png 저장")).toEqual(["generated\\매출 차트.png"])
    expect(out('"C:\\a b\\generated\\x.html", "C:\\a b\\generated\\y.pdf"')).toEqual([
      "C:\\a b\\generated\\x.html",
      "C:\\a b\\generated\\y.pdf",
    ])
    expect(out("./generated/table.csv and out/generated/page.md")).toEqual(["./generated/table.csv", "out/generated/page.md"])
    expect(out("and/or saved to generated/a.png")).toEqual(["generated/a.png"])
  })
})
