import { createEffect, on, onCleanup, untrack } from "solid-js"
import type { ActiveComposerAdapter } from "@/composer/adapter"
import { useLanguage } from "@/runtime/i18n/language"
import { showToast } from "@/shell/notifications/toast"
import type { SessionRequestModel } from "./model"
import { readPermissionAnswer } from "./permission-answer"

/** A request this new may not be the one the user was answering when they pressed Enter. */
const JUST_SHOWN_MS = 500
/** The same for a message begun before the request appeared: long enough to have seen it. */
const JUST_SHOWN_WHILE_TYPING_MS = 1_500

const STOP_TIMEOUT_MS = 10_000

/** MoruDesk: answers the permission request on screen with what the user types in the composer. */
export function createPermissionReply(input: {
  requests: Pick<SessionRequestModel, "permissionRequest" | "permissionResponding" | "decide">
  /** Whether the request was on screen; brings it there when it was not. */
  show: () => boolean
  blank: () => boolean
  sessionID: string
  working: () => boolean
}): NonNullable<ActiveComposerAdapter["answer"]> {
  const language = useLanguage()
  const requestID = () => input.requests.permissionRequest()?.id
  let shown = 0
  // A message begun before the request appeared is about something else, unless it is a plain yes or no.
  let begun = false
  // A message is on its way once the turn it declined has stopped.
  let sending = false
  // Another conversation is open now. The composer's agent, model and comments are that one's, so a message that still
  // waits must not go out with them: it stays in this session's composer.
  let left = false
  onCleanup(() => {
    left = true
  })

  // Declining stops the turn, and the server leaves a message that comes before the stop waiting. One for a subagent's
  // request goes to this session, which works on. False when the decline did not go through.
  const stopped = async (request: { id: string; sessionID: string }) => {
    const until = performance.now() + STOP_TIMEOUT_MS
    const pending = () => requestID() === request.id
    const busy = () => pending() || (request.sessionID === input.sessionID && input.working())

    sending = true
    while (!left && busy() && performance.now() < until) await new Promise((resolve) => setTimeout(resolve, 50))

    sending = false

    if (left) {
      showToast({
        title: language.t("multicode.permission.unsent"),
        description: language.t("multicode.permission.unsent.description"),
      })

      return false
    }

    return !pending()
  }

  createEffect(
    on(requestID, (id) => {
      shown = performance.now()
      begun = !!id && !untrack(input.blank)
    }),
  )
  createEffect(() => {
    if (input.blank()) begun = false
  })

  return {
    placeholder: () => (requestID() ? language.t("multicode.permission.placeholder") : undefined),
    take: (text) => {
      if (sending) return "wait"
      const request = input.requests.permissionRequest()

      if (!request) return "send"
      const answer = readPermissionAnswer(text)

      if (!answer || (begun && answer.instead)) return "send"

      if (input.requests.permissionResponding()) return "wait"

      if (performance.now() - shown < (begun ? JUST_SHOWN_WHILE_TYPING_MS : JUST_SHOWN_MS)) return "wait"

      // Nobody approves what they have not seen: the first Enter shows the request, the next one answers it.
      if (!input.show()) {
        shown = performance.now()

        return "wait"
      }

      // Like the button, "always" is there only for a request that can be saved.
      const decision = answer.decision === "always" && !request.save?.length ? "once" : answer.decision
      input.requests.decide(decision)

      return answer.instead ? stopped(request) : "taken"
    },
  }
}
