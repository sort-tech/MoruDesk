import { afterAll, beforeAll, beforeEach, expect, mock, test } from "bun:test"
import { createRoot, createSignal } from "solid-js"
import type { SessionRequestModel } from "@/session/requests/model"
import type { createPermissionReply as Create } from "@/session/requests/permission-reply"

const toasts: { title?: string }[] = []
let createPermissionReply: typeof Create

beforeAll(async () => {
  mock.module("@/runtime/i18n/language", () => ({ useLanguage: () => ({ t: (key: string) => key }) }))
  mock.module("@/shell/notifications/toast", () => ({ showToast: (toast: { title?: string }) => toasts.push(toast) }))
  createPermissionReply = (await import("@/session/requests/permission-reply")).createPermissionReply
})

afterAll(() => mock.restore())

beforeEach(() => {
  toasts.length = 0
})

function harness() {
  const [request, setRequest] = createSignal<{ id: string; sessionID: string } | undefined>({
    id: "per_1",
    sessionID: "ses_1",
  })
  const [working, setWorking] = createSignal(true)
  const decisions: string[] = []

  return createRoot((dispose) => ({
    dispose,
    decisions,
    answer: createPermissionReply({
      requests: {
        permissionRequest: request,
        permissionResponding: () => false,
        decide: (decision: string) => {
          decisions.push(decision)
          setRequest(undefined)
        },
      } as unknown as Pick<SessionRequestModel, "permissionRequest" | "permissionResponding" | "decide">,
      show: () => true,
      blank: () => true,
      sessionID: "ses_1",
      working,
    }),
    stop: () => setWorking(false),
  }))
}

const seen = () => new Promise((resolve) => setTimeout(resolve, 550))

test("sends what to do instead once the declined turn has stopped", async () => {
  const reply = harness()
  await seen()
  const sent = reply.answer.take("표로 정리해줘")
  expect(reply.decisions).toEqual(["reject"])
  expect(reply.answer.take("또")).toBe("wait")
  reply.stop()
  expect(await sent).toBe(true)
  expect(toasts).toEqual([])
  reply.dispose()
})

test("keeps the message in its composer when another conversation opens before the turn stops", async () => {
  const reply = harness()
  await seen()
  const sent = reply.answer.take("표로 정리해줘")
  reply.dispose()
  reply.stop()
  expect(await sent).toBe(false)
  expect(toasts.map((toast) => toast.title)).toEqual(["multicode.permission.unsent"])
})
