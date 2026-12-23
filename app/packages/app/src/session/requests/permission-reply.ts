import { createEffect, on, untrack } from "solid-js"
import type { ActiveComposerAdapter } from "@/composer/adapter"
import { useLanguage } from "@/runtime/i18n/language"
import type { SessionRequestModel } from "./model"
import { readPermissionAnswer } from "./permission-answer"

/** A request this new may not be the one the user was answering when they pressed Enter. */
const JUST_SHOWN_MS = 500
/** The same for a message begun before the request appeared: long enough to have seen it. */
const JUST_SHOWN_WHILE_TYPING_MS = 1_500

/** MoruDesk: answers the permission request on screen with what the user types in the composer. */
export function createPermissionReply(input: {
  requests: Pick<SessionRequestModel, "permissionRequest" | "permissionResponding" | "decide">
  /** Whether the request was on screen; brings it there when it was not. */
  show: () => boolean
  blank: () => boolean
}): NonNullable<ActiveComposerAdapter["answer"]> {
  const language = useLanguage()
  const requestID = () => input.requests.permissionRequest()?.id
  let shown = 0
  // A message begun before the request appeared is about something else, unless it is a plain yes or no.
  let begun = false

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
      const request = input.requests.permissionRequest()

      if (!request) return "send"
      const answer = readPermissionAnswer(text)

      if (!answer || (begun && "feedback" in answer)) return "send"

      if (input.requests.permissionResponding()) return "wait"

      if (performance.now() - shown < (begun ? JUST_SHOWN_WHILE_TYPING_MS : JUST_SHOWN_MS)) return "wait"

      // Nobody approves what they have not seen: the first Enter shows the request, the next one answers it.
      if (!input.show()) {
        shown = performance.now()

        return "wait"
      }

      // Like the button, "always" is there only for a request that can be saved.
      const decision = answer.decision === "always" && !request.save?.length ? "once" : answer.decision
      input.requests.decide(decision, "feedback" in answer ? answer.feedback : undefined)

      return "taken"
    },
  }
}
