import { describe, expect, test } from "bun:test"
import { parseMultiCodeCommand } from "./multicode-command"

describe("parseMultiCodeCommand", () => {
  test("shows the command and the request only", () => {
    const text = '<multicode-instructions command="image">\n지시문\n- 규칙\n</multicode-instructions>\n\n요청: 나르는 치킨'
    expect(parseMultiCodeCommand(text)).toBe("/image 나르는 치킨")
  })

  test("keeps an unlabeled request and a command without one", () => {
    expect(parseMultiCodeCommand('<multicode-instructions command="excel">x</multicode-instructions>\n\n표 정리')).toBe(
      "/excel 표 정리",
    )
    expect(parseMultiCodeCommand('<multicode-instructions command="review">x</multicode-instructions>')).toBe("/review")
  })

  test("leaves other messages alone", () => {
    expect(parseMultiCodeCommand("안녕하세요")).toBeUndefined()
  })
})
