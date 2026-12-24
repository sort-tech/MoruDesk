export * as SessionStopTree from "./stop-tree.js"

import { Effect } from "effect"
import { CodeModeAgents } from "../codemode/agents.js"
import type { Job } from "../job.js"
import type { Session } from "../session.js"
import type { SessionSchema } from "./schema.js"

export const make = (sessions: Session.Interface, jobs: Job.Interface) => {
  const cancelPendingInbox = (sessionID: SessionSchema.ID) =>
    Effect.gen(function* () {
      const pending = yield* sessions.inbox(sessionID).pipe(Effect.orElseSucceed(() => []))
      yield* Effect.forEach(
        pending,
        (item) => sessions.cancelInbox({ sessionID, inboxID: item.id }).pipe(Effect.ignore),
        { discard: true },
      )
    })

  // Stops and joins everything a worker owns: queued inbox items, background jobs, its active execution, and any
  // descendants. Marks children stopping before cancelling their jobs so no late settlement reports to a parent, and
  // cancels jobs quietly so a notifier that runs after the marks are gone still sends nothing.
  const stopTree = (sessionID: SessionSchema.ID): Effect.Effect<void> =>
    Effect.gen(function* () {
      CodeModeAgents.markStopping(sessionID)
      return yield* Effect.gen(function* () {
        const stoppedChildren = new Set<SessionSchema.ID>()
        while (true) {
          yield* cancelPendingInbox(sessionID)
          const knownChildren = yield* sessions.list({ parentID: sessionID, limit: 1000 }).pipe(Effect.orDie)
          for (const item of knownChildren.data) CodeModeAgents.markStopping(item.id)
          yield* Effect.gen(function* () {
            // MoruDesk: one that waits for its turn, or for its own subagents, only has its job to end it. Cancelled
            // first, it would keep the outcome of its last turn, as if it had finished.
            if (!(yield* sessions.active).has(sessionID)) yield* sessions.interrupt(sessionID)
            yield* jobs.cancelSession(sessionID, { quiet: true })
            yield* sessions.interrupt(sessionID)
            yield* sessions.wait(sessionID).pipe(Effect.catchTag("Session.NotFoundError", () => Effect.void))
            yield* jobs.cancelSession(sessionID, { quiet: true })
            const children = yield* sessions.list({ parentID: sessionID, limit: 1000 }).pipe(Effect.orDie)
            for (const item of children.data) {
              stoppedChildren.add(item.id)
              yield* stopTree(item.id)
            }
          }).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                for (const item of knownChildren.data) CodeModeAgents.unmarkStopping(item.id)
              }),
            ),
          )
          const remainingInbox = yield* sessions.inbox(sessionID).pipe(Effect.orElseSucceed(() => []))
          const stillActive = (yield* sessions.active).has(sessionID)
          const nextChildren = yield* sessions.list({ parentID: sessionID, limit: 1000 }).pipe(Effect.orDie)
          const hasNewChild = nextChildren.data.some((item) => !stoppedChildren.has(item.id))
          if (remainingInbox.length === 0 && !stillActive && !hasNewChild) return
        }
      }).pipe(Effect.ensuring(Effect.sync(() => CodeModeAgents.unmarkStopping(sessionID))))
    })

  /**
   * MoruDesk: stops everything a subagent started, with `self` stopping the subagent itself. Nothing below reports, so
   * nothing wakes it again.
   */
  const stopBelow = <A>(sessionID: SessionSchema.ID, self: Effect.Effect<A>) =>
    Effect.gen(function* () {
      const children = sessions.list({ parentID: sessionID, limit: 1000 }).pipe(
        Effect.orDie,
        Effect.map((page) => page.data),
      )
      const marked = yield* children
      for (const child of marked) CodeModeAgents.markStopping(child.id)
      return yield* Effect.gen(function* () {
        const owned = (yield* jobs.backgroundJobs).filter(
          (job) => job.sessionID === sessionID && job.status === "running" && job.kind !== "subagent",
        )
        yield* Effect.forEach(owned, (job) => jobs.cancel(job.id, { quiet: true }), { discard: true })
        const result = yield* self
        // Listed again: it may have started one until it stopped.
        yield* Effect.forEach(yield* children, (child) => stopTree(child.id), {
          concurrency: "unbounded",
          discard: true,
        })
        return result
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            for (const child of marked) CodeModeAgents.unmarkStopping(child.id)
          }),
        ),
      )
    })

  return { cancelPendingInbox, stopTree, stopBelow }
}
