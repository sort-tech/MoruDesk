import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import type { ServerCtx } from "@/runtime/server/runtime"
import { errorMessage } from "@/shell/layout/helpers"
import { showToast } from "@/shell/notifications/toast"

// MoruDesk: stops a subagent and everything below it, from any list that shows it.
export function createSubagentStop() {
  const language = useLanguage()
  const [stopping, setStopping] = createStore<Record<string, true | undefined>>({})

  return {
    stopping: (sessionID: string) => !!stopping[sessionID],
    async stop(ctx: ServerCtx, sessionID: string) {
      if (stopping[sessionID]) return
      setStopping(sessionID, true)
      const job = ctx.data.job.list().some((job) => job.kind === "subagent" && job.childSessionID === sessionID)

      // Cancelling its job also stops everything below it, and drops one that has yet to start.
      await (
        job ? ctx.sdk.api.experimental.job.cancel({ id: sessionID }) : ctx.sdk.api.session.interrupt({ sessionID })
      ).catch((error) =>
        showToast({
          title: language.t("common.requestFailed"),
          description: errorMessage(error, language.t("common.requestFailed")),
        }),
      )
      setStopping(sessionID, undefined)
    },
  }
}
