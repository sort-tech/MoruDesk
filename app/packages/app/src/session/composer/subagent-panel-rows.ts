import { subagentFinished, type SubagentStatus } from "../subagent-status"

/** How long a subagent that failed or was stopped stays in the panel. One that succeeded leaves at once. */
export const SUBAGENT_LINGER_MS = 30_000

export type SubagentNode = {
  readonly id: string
  readonly parentID: string
  readonly created: number
  readonly status: SubagentStatus | undefined
}

export type SubagentPanelRow = {
  readonly id: string
  /** 1 for a direct subagent of the open one, which is listed among its siblings. */
  readonly depth: 0 | 1
  /** Unfinished subagents below it that have no row of their own. */
  readonly more: number
}

/**
 * MoruDesk: the rows around the open session, as in Claude Code: the subagents beside it, its own direct ones under it,
 * and `path`, the way back up to the main session. The rest only counts in `more`.
 */
export function subagentPanelRows(input: {
  readonly root: string
  readonly current: string
  /** Every subagent that may show, with the open one and those above it whatever their status. */
  readonly nodes: readonly SubagentNode[]
}): { readonly path: readonly string[]; readonly rows: readonly SubagentPanelRow[] } {
  const nodes = new Map(input.nodes.map((node) => [node.id, node]))

  // A row keeps its place while its status changes, so none moves under the pointer. Newer session IDs sort first.
  const children = Map.groupBy(
    input.nodes.toSorted((a, b) => a.created - b.created || (a.id < b.id ? 1 : -1)),
    (node) => node.parentID,
  )

  const below = (id: string) => {
    const seen = new Set([id])

    // A set visits what is added to it on the way.
    for (const parent of seen) for (const node of children.get(parent) ?? []) seen.add(node.id)
    seen.delete(id)

    return [...seen].filter((id) => !subagentFinished(nodes.get(id)?.status)).length
  }

  const path: string[] = []
  let id = nodes.get(input.current)?.parentID

  while (id && !path.includes(id)) {
    path.unshift(id)
    id = nodes.get(id)?.parentID
  }

  const under = (parentID: string, depth: 0 | 1) =>
    (children.get(parentID) ?? []).map((node): SubagentPanelRow => ({ id: node.id, depth, more: below(node.id) }))

  if (input.current === input.root) return { path, rows: under(input.root, 0) }

  return {
    path,
    rows: under(path.at(-1) ?? input.root, 0).flatMap((row) =>
      row.id === input.current ? [{ ...row, more: 0 }, ...under(row.id, 1)] : [row],
    ),
  }
}

/** What the panel's heading counts, over the whole conversation. One that only waits for those below it is not work. */
export function subagentPanelCounts(statuses: readonly (SubagentStatus | undefined)[]) {
  const count = (...wanted: SubagentStatus[]) =>
    statuses.filter((status) => status !== undefined && wanted.includes(status)).length

  return {
    running: count("running", "background"),
    attention: count("attention"),
    queued: count("queued"),
    unfinished: statuses.filter((status) => !subagentFinished(status)).length,
  }
}
