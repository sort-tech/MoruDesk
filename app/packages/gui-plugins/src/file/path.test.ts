import { describe, expect, test } from "bun:test"
import { openInAppParentPath, opensInProgram, resolveOpenInAppPath } from "./path"

describe("resolveOpenInAppPath", () => {
  test("joins relative paths using the workspace separator", () => {
    expect(resolveOpenInAppPath("/workspace/project", "src/file.ts")).toBe("/workspace/project/src/file.ts")
    expect(resolveOpenInAppPath("C:\\workspace\\project", "src/file.ts")).toBe("C:\\workspace\\project\\src\\file.ts")
  })

  test("preserves absolute POSIX, Windows, and UNC paths", () => {
    expect(resolveOpenInAppPath("/workspace", "/tmp/file.ts")).toBe("/tmp/file.ts")
    expect(resolveOpenInAppPath("C:/workspace", "D:\\src\\file.ts")).toBe("D:\\src\\file.ts")
    expect(resolveOpenInAppPath("C:/workspace", "\\\\server\\share\\file.ts")).toBe("\\\\server\\share\\file.ts")
    expect(resolveOpenInAppPath("C:/workspace", "\\src\\file.ts")).toBe("\\src\\file.ts")
  })

  test("keeps in-memory skill URIs out of the workspace", () => {
    expect(resolveOpenInAppPath("/workspace", "skill://report/SKILL.md")).toBe("skill://report/SKILL.md")
  })
})

describe("openInAppParentPath", () => {
  test("preserves POSIX and Windows roots", () => {
    expect(openInAppParentPath("/file.ts")).toBe("/")
    expect(openInAppParentPath("/workspace/file.ts")).toBe("/workspace")
    expect(openInAppParentPath("C:\\file.ts")).toBe("C:\\")
    expect(openInAppParentPath("C:\\workspace\\file.ts")).toBe("C:\\workspace")
    expect(openInAppParentPath("\\\\server\\share\\file.ts")).toBe("\\\\server\\share")
  })
})

describe("opensInProgram", () => {
  test.each(["C:/Users/me/기본 프로젝트/동의서.hwpx", "generated/a.HWP", "/tmp/b.hwp"])("%s", (path) => {
    expect(opensInProgram(path)).toBe(true)
  })

  test.each([
    "/tmp/b.doc",
    "c.xls",
    "d.ppt",
    "a.docx",
    "a.xlsx",
    "a.pptx",
    "a.pdf",
    "a.exe",
    "a.bat",
    "a.hwpx.lnk",
    "a.docm",
    "//host/share/a.hwp",
    "lnx:/home/me/a.hwp",
  ])("not %s", (path) => {
    expect(opensInProgram(path)).toBe(false)
  })
})
