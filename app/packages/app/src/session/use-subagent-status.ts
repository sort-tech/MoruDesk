import { createMemo } from "solid-js"
import { useServer } from "@/runtime/server/current"
import { needsUser } from "@/session/requests/auto-approve-machine"
import { projectSettingsKey, useSettings } from "@/settings/model"
import { liveSubagentStatuses, type SubagentStatus } from "./subagent-status"

// MoruDesk: reads the status of any subagent in the conversation the given session belongs to.
export function useSubagentStatus(sessionID: () => string | undefined) {
  const server = useServer()
  const settings = useSettings()

  const live = createMemo(() => {
    const id = sessionID()
    const data = server.ctx.data
    const running = data.session.active().filter((id) => data.session.status(id) === "running")

    return liveSubagentStatuses({
      jobs: id ? data.job.list(data.session.root(id)) : [],
      running,
      asking: running.filter((id) => {
        if (data.session.form.list(id)?.length) return true

        const enabled = settings.permissions.autoApproves(
          projectSettingsKey(server.ctx.sdk.scope, data.session.get(id)?.projectID),
        )

        return data.session.permission
          .list(id)
          ?.some((item) =>
            needsUser(server.ctx.autoApprove.state(item.id), enabled && item.metadata?.required !== true),
          )
      }),
      parent: (id) => data.session.get(id)?.parentID,
    })
  })

  return (id: string): SubagentStatus | undefined => live().get(id) ?? server.ctx.data.session.get(id)?.outcome
}
