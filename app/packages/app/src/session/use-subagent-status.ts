import { createMemo } from "solid-js"
import { useServer } from "@/runtime/server/current"
import type { ServerCtx } from "@/runtime/server/runtime"
import { needsUser } from "@/session/requests/auto-approve-machine"
import { projectSettingsKey, useSettings } from "@/settings/model"
import { liveSubagentStatuses, type SubagentStatus } from "./subagent-status"

// MoruDesk: reads the status of any subagent on the current server.
export function useSubagentStatus() {
  const server = useServer()

  return createSubagentStatus(server.ctx, useSettings())
}

/** The requests of a session that wait for the user, leaving out what the app answers itself. */
export function pendingApprovals(ctx: ServerCtx, settings: ReturnType<typeof useSettings>, sessionID: string) {
  const enabled = settings.permissions.autoApproves(
    projectSettingsKey(ctx.sdk.scope, ctx.data.session.get(sessionID)?.projectID),
  )

  return (ctx.data.session.permission.list(sessionID) ?? []).filter((item) =>
    needsUser(ctx.autoApprove.state(item.id), enabled && item.metadata?.required !== true),
  )
}

/** The status of any subagent on a server that need not be the current one, as in the side bar. */
export function createSubagentStatus(ctx: ServerCtx, settings: ReturnType<typeof useSettings>) {
  const data = ctx.data

  const live = createMemo(
    () => {
      const running = data.session.active()
      const jobs = data.job.list()

      return liveSubagentStatuses({
        jobs,
        running,
        // A command that waits long for approval moves to the background, and its session's turn ends without an answer.
        asking: [...new Set([...running, ...jobs.map((job) => job.sessionID)])].filter((id) => {
          if (data.session.form.list(id)?.length) return true

          return pendingApprovals(ctx, settings, id).length > 0
        }),
        parent: (id) => data.session.get(id)?.parentID,
      })
    },
    undefined,
    { equals: (a, b) => a.size === b.size && [...a].every(([id, status]) => b.get(id) === status) },
  )

  return (id: string): SubagentStatus | undefined => live().get(id) ?? data.session.get(id)?.outcome
}
