import { describe, expect, test } from "bun:test"
import { readPermissionAnswer } from "./permission-answer"

const decisions = (messages: string[]) => messages.map((message) => [message, readPermissionAnswer(message)])

describe("readPermissionAnswer", () => {
  test("approves once when the message only says yes", () => {
    const messages = [
      "승인",
      "승인!",
      "승인해줘",
      "승인합니다",
      "승인할게요",
      "허용",
      "허용해 주세요",
      "진행",
      "진행해",
      "진행해주세요",
      "진행해도 돼",
      "계속 진행해줘",
      "실행해",
      "해",
      "해줘",
      "해도 돼요",
      "이렇게 해도 돼",
      "해도 괜찮아요",
      "진행해도 괜찮아",
      "그렇게 해주세요",
      "네",
      "넵!",
      "예",
      "응",
      "응 진행해줘",
      "ㅇㅇ",
      "ㅇㅋ",
      "좋아요",
      "그래 해줘",
      "네, 승인합니다.",
      "오케이",
      "OK",
      "yes",
      "Yes, go ahead",
      "승인 👍",
    ]
    expect(decisions(messages)).toEqual(messages.map((message) => [message, { decision: "once" }]))
  })

  test("cancels when the message only says no", () => {
    const messages = [
      "하지마",
      "하지 마",
      "하지마세요",
      "하지 말아줘",
      "하지마라",
      "승인하지 마",
      "진행하지 마세요",
      "지우지 마",
      "실행하지마",
      "안돼",
      "안 돼요",
      "안해",
      "승인 안 해",
      "아니",
      "아니요",
      "아니 하지마",
      "ㄴㄴ",
      "취소",
      "취소해줘",
      "중지",
      "멈춰",
      "그만",
      "그만해",
      "거부",
      "거절할게요",
      "No",
      "don't",
      "cancel",
      "stop!",
    ]
    expect(decisions(messages)).toEqual(messages.map((message) => [message, { decision: "reject" }]))
  })

  test("saves the approval only when the user says always", () => {
    for (const message of ["항상 승인", "항상 허용해줘", "Always allow"])
      expect(readPermissionAnswer(message)).toEqual({ decision: "always" })
    expect(readPermissionAnswer("계속 승인")).toEqual({ decision: "once" })
  })

  test("never approves a message that says more than yes", () => {
    const messages = [
      "괜찮아요",
      "괜찮습니다",
      "아니 괜찮아",
      "승인?",
      "이거 해도 돼?",
      "승인하면 어떻게 돼",
      "승인하는데 a.txt 는 빼고",
      "네 그런데 다른 폴더로 해줘",
      "지우지 말고 옮겨줘",
      "다른 파일로 해줘",
      "취소하지 마",
      "멈추지 마",
      "그건 하지 말고 표만 만들어줘",
      "해당 파일은 뭐야",
      "ok but not that file",
      "yes?",
      "진행 상황 알려줘",
      "확인해줘",
      "...",
      "승인".repeat(40),
    ]
    expect(decisions(messages)).toEqual(messages.map((message) => [message, { decision: "reject", instead: true }]))
  })

  test("says nothing for an empty message", () => {
    expect(readPermissionAnswer("  \n")).toBeUndefined()
  })
})
