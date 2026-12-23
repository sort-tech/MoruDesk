export * as SubagentDepth from "./subagent-depth.js"

import { Effect } from "effect"
import { Config } from "../config.js"
import type { Session } from "../session.js"
import type { SessionSchema } from "./schema.js"

/** MoruDesk: how many layers of subagents a conversation may have below it. */
const DEFAULT = 3

/** The configured limit if another generation of children would exceed it. */
export const reached = Effect.fnUntraced(function* (
  parent: SessionSchema.Info,
  sessions: Pick<Session.Interface, "get">,
  config: Config.Interface,
  fallback = DEFAULT,
) {
  const limit = Config.latest(yield* config.entries(), "experimental")?.subagent_depth ?? fallback
  let current = parent
  for (let depth = 0; depth < limit; depth++) {
    if (!current.parentID) return undefined
    current = yield* sessions.get(current.parentID)
  }
  return limit
})
