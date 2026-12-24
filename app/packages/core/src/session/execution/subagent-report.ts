export * as SubagentReport from "./subagent-report.js"

import { Automation } from "@opencode/schema/automation"
import { CodeModeAgents } from "../../codemode/agents.js"
import { Effect, Result } from "effect"
import type { Job } from "../../job.js"
import { Permission } from "../../permission.js"
import { SessionBackground } from "../background.js"
import { SessionInbox } from "../inbox.js"
import { SessionMessage } from "../message.js"
import type { SessionSchema } from "../schema.js"
import type { SessionStore } from "../store.js"
import { SubagentCompletion } from "../subagent-completion.js"
import { SubagentUser } from "../subagent-user.js"

export type Outcome =
  | { readonly type: "succeeded" }
  | { readonly type: "failed"; readonly error: { readonly message: string } }
  | { readonly type: "interrupted"; readonly reason: "user" | "shutdown" }

export type Period = {
  readonly startedSeq: number
  readonly boundGeneration?: number
}

export type Deps = {
  readonly store: Pick<SessionStore.Interface, "get" | "lastAssistantAfter" | "messages" | "drivenByUser" | "release">
  readonly jobs: Job.Interface
  readonly inbox: Inbox
  readonly wake: (sessionID: SessionSchema.ID) => Effect.Effect<void>
  readonly draining: Effect.Effect<ReadonlySet<SessionSchema.ID>>
}

/** Narrow inbox admission so delivery does not depend on the full lifecycle service shape. */
export type Inbox = {
  readonly admit: (request: {
    readonly id: SessionMessage.ID
    readonly sessionID: SessionSchema.ID
    readonly item: SessionInbox.Item
  }) => Effect.Effect<unknown, SessionInbox.LifecycleConflict>
  readonly list: SessionInbox.Interface["list"]
  readonly cancel: SessionInbox.Interface["cancel"]
}

type PostCommit =
  | { readonly type: "none" }
  | { readonly type: "cleanup"; readonly notificationID: SessionMessage.ID }
  | { readonly type: "deliver"; readonly report: Job.SubagentOutboxReport }

export const make = (deps: Deps) => {
  const periods = new Map<SessionSchema.ID, Period>()

  const started = (sessionID: SessionSchema.ID, period: Period) => {
    periods.set(sessionID, period)
  }

  const clear = (sessionID: SessionSchema.ID) => {
    periods.delete(sessionID)
  }

  /**
   * MoruDesk: a subagent whose own subagents still work answers for them once they finish, so what it says until then
   * is no report. Each of them wakes it when it reports.
   */
  const waiting = Effect.fnUntraced(function* (sessionID: SessionSchema.ID) {
    const session = yield* deps.store.get(sessionID)
    if (!session || session.revert || !SubagentUser.reports(session)) return false
    if ((yield* deps.jobs.subagentsOf(sessionID)).length > 0) return true
    // One that just reported has left the jobs, and its report is still to be read.
    return (yield* deps.inbox.list(sessionID)).some(
      (item) =>
        item.type === "synthetic" &&
        item.payload.metadata?.source === "subagent" &&
        item.payload.metadata.quiet !== true,
    )
  })

  /** Ends a period without a report. The next one binds to the same Job. */
  const hold = (sessionID: SessionSchema.ID) => {
    const period = periods.get(sessionID)
    periods.delete(sessionID)
    return () => deps.store.release(sessionID, period?.startedSeq)
  }

  /** The calls the user declined in the subagent's last step, which is what stopped it. */
  const declinedCalls = Effect.fnUntraced(function* (sessionID: SessionSchema.ID) {
    const recent = yield* deps.store
      .messages({ sessionID, order: "desc", limit: 5 })
      .pipe(Effect.orElseSucceed(() => []))
    // A prompt after that step means something else stopped it.
    const last = recent.find((message) => message.type === "assistant" || message.type === "user")
    if (last?.type !== "assistant") return []
    return last.content.flatMap((part) =>
      part.type === "tool" && part.state.status === "error" && part.state.error.message === Permission.DECLINED
        ? [SubagentCompletion.truncate(`${part.name} ${JSON.stringify(part.state.input)}`, 500)]
        : [],
    )
  })

  const resolveBody = Effect.fnUntraced(function* (
    sessionID: SessionSchema.ID,
    outcome: Exclude<Outcome, { readonly type: "interrupted"; readonly reason: "shutdown" }>,
    startedSeq: number | undefined,
    mode: "background" | "none",
    byUser: boolean,
  ): Effect.fn.Return<{ readonly status: Exclude<Job.Status, "running">; readonly body: string } | undefined> {
    if (outcome.type === "failed") return { status: "error", body: outcome.error.message }
    if (outcome.type === "interrupted") {
      const declined = yield* declinedCalls(sessionID)
      return {
        status: "cancelled",
        body: declined.length
          ? [
              "Subagent cancelled: the user declined what it asked to do.",
              ...declined.map((call) => `- ${call}`),
              "Do not start it again, and do not do the same thing yourself another way, unless the user asks.",
            ].join("\n")
          : byUser
            ? SubagentUser.STOPPED
            : "Subagent cancelled",
      }
    }
    // A corrupt message row must not abort the release or skip the outbox row.
    const assistant = yield* deps.store.lastAssistantAfter({ sessionID, afterSeq: startedSeq }).pipe(Effect.result)
    if (Result.isFailure(assistant)) return { status: "error", body: assistant.failure.message }
    if (assistant.success !== undefined) {
      return { status: "completed", body: SubagentCompletion.text(assistant.success) }
    }
    // An empty wake or control-only period has no result to report unless a Job promised one.
    if (mode === "background") return { status: "completed", body: SubagentCompletion.NO_TEXT }
    return undefined
  })

  const hasInactiveWorkerAncestor = Effect.fnUntraced(function* (sessionID: SessionSchema.ID) {
    const seen = new Set<SessionSchema.ID>()
    let current: SessionSchema.ID | undefined = sessionID
    while (current !== undefined && !seen.has(current)) {
      seen.add(current)
      if (CodeModeAgents.isStopping(current)) return true
      const session: SessionSchema.Info | undefined = yield* deps.store.get(current)
      if (!session) return false
      if (CodeModeAgents.isClosedWorker(session.id, session.metadata)) return true
      current = session.parentID
    }
    return false
  })

  const deliverReport = Effect.fnUntraced(function* (report: Job.SubagentOutboxReport) {
    const parentID = report.recovery.parentSessionID
    if (
      !(yield* deps.store.get(parentID)) ||
      CodeModeAgents.isStopping(report.recovery.childSessionID) ||
      (yield* hasInactiveWorkerAncestor(parentID))
    ) {
      yield* deps.jobs.completeBackground(report.notificationID)
      return
    }
    const delivered = yield* SubagentCompletion.deliver(
      {
        synthetic: (notice) =>
          deps.inbox.admit({
            id: notice.id ?? report.notificationID,
            sessionID: notice.sessionID,
            item: {
              type: "synthetic",
              payload: SessionInbox.SyntheticPayload.make({
                text: notice.text,
                description: notice.description,
                metadata: notice.metadata,
              }),
              delivery: "steer",
            },
          }),
      },
      deps.jobs,
      report,
    ).pipe(
      Effect.as(true),
      // Retain the outbox row: the conflict proves the notification ID is already
      // owned elsewhere, so deleting it would lose the report without admitting anything.
      Effect.catchTag("SessionInbox.LifecycleConflict", (conflict) =>
        Effect.logWarning("Subagent report notification ID conflicted in parent inbox", {
          childSessionID: report.recovery.childSessionID,
          parentSessionID: parentID,
          notificationID: report.notificationID,
          conflict,
        }).pipe(Effect.as(false)),
      ),
      // The parent may be deleted in the microsecond after the read above, which surfaces as a
      // foreign-key defect from admission. Treat a missing parent as acknowledged work.
      Effect.catchDefect((defect) =>
        deps.store
          .get(parentID)
          .pipe(
            Effect.flatMap((parent) =>
              parent === undefined
                ? deps.jobs.completeBackground(report.notificationID).pipe(Effect.as(false))
                : Effect.die(defect),
            ),
          ),
      ),
    )
    if (!delivered) return
    if (report.recovery.quiet) {
      // Only the latest unread one matters: what the user said is in the parent's inbox message by message.
      const older = (yield* deps.inbox.list(parentID)).filter(
        (item) =>
          item.type === "synthetic" &&
          item.id !== report.notificationID &&
          item.payload.metadata?.quiet === true &&
          item.payload.metadata.childID === report.recovery.childSessionID,
      )
      yield* Effect.forEach(
        older,
        (item) => deps.inbox.cancel({ sessionID: parentID, id: item.id }).pipe(Effect.ignore),
        { discard: true },
      )
      return
    }
    const parent = yield* deps.store.get(parentID)
    // MoruDesk: a subagent hears its own subagents together, when the last one finishes. One that failed or was stopped
    // is heard at once.
    if (
      parent &&
      report.status === "completed" &&
      SubagentUser.reports(parent) &&
      (yield* deps.jobs.subagentsOf(parentID)).length > 0
    )
      return
    if (parent && !parent.revert && !(yield* hasInactiveWorkerAncestor(parentID))) yield* deps.wake(parentID)
  })

  const prepare = Effect.fnUntraced(function* (
    sessionID: SessionSchema.ID,
    outcome: Exclude<Outcome, { readonly type: "interrupted"; readonly reason: "shutdown" }>,
    byUser = false,
  ) {
    const period = periods.get(sessionID)
    periods.delete(sessionID)
    const jobState = yield* deps.jobs.prepareSubagentReport(sessionID, period?.boundGeneration)
    const initial = yield* deps.store.get(sessionID)
    // An automation run's child or a Code Mode agent() child finishes quietly; only a follow-up the parent sent through a Job reports back.
    if (
      (!initial?.parentID ||
        Automation.isRunSession(sessionID) ||
        CodeModeAgents.sessionMarker(sessionID, initial.metadata) !== undefined) &&
      jobState.mode === "none"
    ) {
      return {
        commit: () => deps.store.release(sessionID, period?.startedSeq),
        deliver: Effect.void,
      }
    }
    // MoruDesk: the parent asked for nothing here, so its answer waits until the user talks to the parent again.
    const quiet = jobState.mode === "none" && (yield* deps.store.drivenByUser(sessionID))
    const running = initial?.parentID
      ? yield* SessionBackground.outstanding(deps.jobs, deps.store, sessionID, yield* deps.draining)
      : []

    const box: { postCommit: PostCommit } = { postCommit: { type: "none" } }

    // Runs inside Bus.publish's BEGIN IMMEDIATE transaction: pure flat db.* + Clock only.
    // Never touch Job's SynchronizedRef or open a nested transaction here.
    const commit = () =>
      Effect.gen(function* () {
        box.postCommit = { type: "none" }
        yield* deps.store.release(sessionID, period?.startedSeq)
        const child = yield* deps.store.get(sessionID)
        const parent = child?.parentID ? yield* deps.store.get(child.parentID) : undefined
        if (
          !child?.parentID ||
          !parent ||
          CodeModeAgents.isStopping(sessionID) ||
          (yield* hasInactiveWorkerAncestor(parent.id))
        ) {
          if (jobState.mode === "background") {
            yield* deps.jobs.deleteBackgroundRow(jobState.notificationID)
            box.postCommit = { type: "cleanup", notificationID: jobState.notificationID }
          }
          return
        }
        const resolved = yield* resolveBody(sessionID, outcome, period?.startedSeq, jobState.mode, byUser)
        if (!resolved) return
        const recovery =
          jobState.mode === "background"
            ? jobState.recovery
            : {
                kind: "subagent" as const,
                parentSessionID: child.parentID,
                childSessionID: child.id,
                agent: child.agent ?? "subagent",
                description: child.title ?? "Subagent",
              }
        const report: Job.SubagentOutboxReport = {
          notificationID: jobState.mode === "background" ? jobState.notificationID : SessionMessage.ID.create(),
          // A person's stop also stops what the subagent started.
          recovery: {
            ...recovery,
            outstanding: byUser && outcome.type === "interrupted" ? [] : running,
            ...(quiet ? { quiet } : {}),
          },
          status: resolved.status,
          ...(resolved.status === "completed" ? { output: resolved.body } : { error: resolved.body }),
          ...(jobState.mode === "background" ? { startedAt: jobState.startedAt } : {}),
        }
        yield* deps.jobs.recordSubagentReport(report)
        box.postCommit = { type: "deliver", report }
      })

    const deliver = Effect.uninterruptible(
      Effect.suspend(() => {
        const current = box.postCommit
        if (current.type === "none") return Effect.void
        if (current.type === "cleanup") return deps.jobs.completeBackground(current.notificationID)
        return deliverReport(current.report)
      }),
    )

    return { commit, deliver }
  })

  return { started, clear, waiting, hold, prepare }
}
