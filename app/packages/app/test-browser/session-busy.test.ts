import { expect, test } from "bun:test"
import type { ServerCtx } from "@/runtime/server/runtime"
import { sessionBusy } from "@/shell/layout/project-avatar-state"

const data = (status: "idle" | "running", pending: readonly unknown[]) =>
  // SAFETY: sessionBusy only reads these two.
  ({ session: { status: () => status, pending: { list: () => pending } } }) as unknown as ServerCtx["data"]

const said = { type: "user", payload: { text: "Leave Busan out" } }

const toldSubagent = {
  type: "user",
  payload: {
    text: "[I told the subagent this directly]\nLeave Busan out",
    metadata: { source: "subagent-user", childID: "ses_1", title: "Busan", text: "Leave Busan out" },
  },
}

test("what the user told a subagent leaves the idle main conversation idle", () => {
  expect(sessionBusy(data("idle", [toldSubagent, { type: "synthetic", payload: { text: "report" } }]), "ses_0")).toBe(
    false,
  )
  expect(sessionBusy(data("running", [toldSubagent]), "ses_0")).toBe(true)
})

test("a message still to be answered keeps the conversation busy", () => {
  expect(sessionBusy(data("idle", [said]), "ses_0")).toBe(true)
  expect(sessionBusy(data("idle", [toldSubagent, said]), "ses_0")).toBe(true)
})
