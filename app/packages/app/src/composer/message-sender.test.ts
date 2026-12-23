import { describe, expect, test } from "bun:test"
import { readPromptPresentation } from "./comment-note"
import { readMessageSender } from "./message-sender"

describe("readMessageSender", () => {
  test("reads who sent it and what was said", () => {
    expect(readMessageSender({ source: "parent", text: "Survey sales" })).toEqual({
      source: "parent",
      text: "Survey sales",
    })
    expect(
      readMessageSender({ source: "subagent-user", childID: "ses_1", title: "Sales survey", text: "Leave Busan out" }),
    ).toEqual({ source: "subagent-user", title: "Sales survey", text: "Leave Busan out" })
  })

  test("reverting, forking and jumping use what was said, not the lines added for the model", () => {
    const metadata = { source: "subagent-user", childID: "ses_1", title: "Sales survey", text: "Leave Busan out" }

    expect(readPromptPresentation(metadata)?.displayText).toBe("Leave Busan out")
  })

  test("leaves the user's own messages alone", () => {
    expect(readMessageSender(undefined)).toBeUndefined()
    expect(readMessageSender({ direct: true, displayText: "hello" })).toBeUndefined()
    expect(readMessageSender({ source: "subagent", childID: "ses_1" })).toBeUndefined()
  })
})
