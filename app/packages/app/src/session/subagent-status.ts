import type { JobInfo, SessionInfo } from "@opencode/client/promise"
import { sessionTitle } from "@/session/title"

// MoruDesk: what a subagent is doing, decided here once so its card, its own screen and the header never disagree.
// `attention` waits for the user's approval or answer, `queued` has yet to start, `waiting` is done talking until the
// subagents below it finish, and `background` has only commands left running.
export type LiveSubagentStatus = "attention" | "attentionBelow" | "running" | "queued" | "waiting" | "background"

export type SubagentStatus = LiveSubagentStatus | NonNullable<SessionInfo["outcome"]>

/** The sessions of a conversation that are not done yet. One that is missing here is done, or never ran. */
export function liveSubagentStatuses(input: {
  jobs: readonly JobInfo[]
  running: readonly string[]
  asking: readonly string[]
  parent: (sessionID: string) => string | undefined
}): ReadonlyMap<string, LiveSubagentStatus> {
  const subagents = input.jobs.filter((job) => job.kind === "subagent")
  // A job also names its child's parent, for a child whose session is still loading.
  const parents = new Map<string, string>(subagents.map((job) => [job.childSessionID, job.sessionID]))

  const above = (sessionID: string) => {
    const seen = new Set<string>()
    let id = input.parent(sessionID) ?? parents.get(sessionID)

    while (id && !seen.has(id)) {
      seen.add(id)
      id = input.parent(id) ?? parents.get(id)
    }

    return [...seen]
  }

  const children = subagents.map((job) => job.childSessionID)
  const mark = (status: LiveSubagentStatus) => (id: string) => [id, status] as const

  // Later entries win.
  return new Map<string, LiveSubagentStatus>([
    ...input.jobs.filter((job) => job.kind !== "subagent").map((job) => mark("background")(job.sessionID)),
    // Between two turns, such as when the last report below just reached it.
    ...children.map(mark("running")),
    ...[...children, ...input.running].flatMap(above).map(mark("waiting")),
    ...subagents.filter((job) => job.queued).map((job) => mark("queued")(job.childSessionID)),
    ...input.running.map(mark("running")),
    ...input.asking.flatMap(above).map(mark("attentionBelow")),
    ...input.asking.map(mark("attention")),
  ])
}

/** Whether its work goes on: neither finished nor yet to start. */
export function subagentWorking(status: SubagentStatus | undefined) {
  return status === "attention" || status === "attentionBelow" || status === "running" || status === "waiting"
}

/** Whether it has nothing left to do. One that never ran has no status and nothing to do either. */
export function subagentFinished(status: SubagentStatus | undefined) {
  return status === undefined || status === "succeeded" || status === "failed" || status === "interrupted"
}

export function subagentStatusKey(status: SubagentStatus) {
  if (status === "running" || status === "succeeded" || status === "failed" || status === "interrupted")
    return `session.child.status.${status}` as const

  return `multicode.subagent.status.${status}` as const
}

/** The name to call a session by when it is a subagent itself; undefined for the main session. */
export function subagentTitle(session: Pick<SessionInfo, "title" | "parentID"> | undefined) {
  return session?.parentID ? sessionTitle(session.title) : undefined
}
