import { describe, expect, test } from "bun:test"
import { markDocumentPaths } from "./document-links"

const path = "C:\\Users\\a\\Documents\\기본 프로젝트\\generated\\개인정보 동의서.hwpx"

describe("markDocumentPaths", () => {
  test("a bare path becomes inline code", () => {
    expect(markDocumentPaths(path)).toBe(`\`${path}\``)
    expect(markDocumentPaths(`파일 위치: ${path}`)).toBe(`파일 위치: \`${path}\``)
    expect(markDocumentPaths(`- **파일**: ${path}  `)).toBe(`- **파일**: \`${path}\`  `)
    expect(markDocumentPaths(`(${path})`)).toBe(`(\`${path}\`)`)
    expect(markDocumentPaths(`${path}에 저장했습니다.`)).toBe(`\`${path}\`에 저장했습니다.`)
    expect(markDocumentPaths(`**${path}**`)).toBe(`**\`${path}\`**`)
  })

  test("two paths on one line stay two", () => {
    expect(markDocumentPaths(String.raw`C:\a b\x.xlsx, C:\a b\y.png`)).toBe(
      "`" + String.raw`C:\a b\x.xlsx` + "`, `" + String.raw`C:\a b\y.png` + "`",
    )
  })

  test("a fence that holds only paths becomes inline code", () => {
    expect(markDocumentPaths("저장했습니다:\n```\n" + path + "\n```\n끝")).toBe("저장했습니다:\n\n`" + path + "`\n\n끝")
    expect(markDocumentPaths("```text\n" + path + "\n" + path + "\n```")).toBe("\n`" + path + "`\n\n`" + path + "`\n")
  })

  test("code stays as it is", () => {
    for (const text of [
      "`" + path + "`",
      "```powershell\nStart-Process " + path + "\n```",
      "```\n" + path,
      "    copy " + path,
      "https://example.com/a.html",
      "12:30/1.5 비율",
    ])
      expect(markDocumentPaths(text)).toBe(text)
  })

  test("a link to a path with spaces gets angle brackets", () => {
    expect(markDocumentPaths(`[동의서](${path})`)).toBe(
      "[동의서](<C:/Users/a/Documents/기본 프로젝트/generated/개인정보 동의서.hwpx>)",
    )
  })
})
