export * as SessionExecution from "./execution.js"

import { Cause, Context, Deferred, Effect, Exit, Layer } from "effect"
import { Bus } from "../bus.js"
import { CodeModeAgents } from "../codemode/agents.js"
import { CodeModeJob } from "../codemode/job.js"
import { Database } from "../database/database.js"
import { Job } from "../job.js"
import { Instance } from "../instance/service.js"
import { makeGlobalNode } from "@opencode/util/effect/app-node"
import { SessionEvent } from "./event.js"
import { SessionInbox } from "./inbox.js"
import { SubagentReport } from "./execution/subagent-report.js"
import { SessionRunCoordinator } from "./run-coordinator.js"
import { SessionRunner } from "./runner/index.js"
import { SessionSchema } from "./schema.js"
import { SessionStore } from "./store.js"
import { SubagentUser } from "./subagent-user.js"
import { SessionSynthetic } from "./synthetic.js"
import { toSessionError } from "./to-session-error.js"

export interface Interface {
  /** Snapshots active execution owned by this process. */
  readonly active: Effect.Effect<ReadonlySet<SessionSchema.ID>>
  /** Checks process-local ownership, including interruption cleanup and terminal settlement. */
  readonly isActive: (sessionID: SessionSchema.ID) => Effect.Effect<boolean>
  /**
   * Starts execution while idle or joins the active execution. `continued` picks up a turn a
   * restart interrupted, so queued prompts keep waiting until that turn ends.
   */
  readonly resume: (
    sessionID: SessionSchema.ID,
    options?: {
      readonly continued?: boolean
      /**
       * MoruDesk: resolves when a subagent has reported, which it does once its own subagents have. `held` is one that
       * already waits for them, as a restart finds it: it is not started.
       */
      readonly report?: "next" | "held"
    },
  ) => Effect.Effect<void, SessionRunner.RunError>
  /** Registers newly recorded work. Repeated wakeups may coalesce. */
  readonly wake: (sessionID: SessionSchema.ID) => Effect.Effect<void>
  /**
   * Interrupt active work owned by this process. Idle interruption is a no-op. Resolves once
   * the interruption is accepted; cleanup settles asynchronously in the execution fiber.
   * Returns whether an active execution was interrupted. Compose with `awaitIdle` when
   * settlement matters.
   */
  readonly interrupt: (
    sessionID: SessionSchema.ID,
    options?: {
      readonly resume?: boolean
      /** MoruDesk: a person pressed Stop, so a subagent's parent is told to leave it stopped. */
      readonly byUser?: boolean
    },
  ) => Effect.Effect<boolean>
  /** Resolves once this process owns no active execution for the Session. Returns immediately when idle and never starts work. */
  readonly awaitIdle: (sessionID: SessionSchema.ID) => Effect.Effect<void>
}

/** Routes execution from a Session ID to its selected instance's runner. */
export class Service extends Context.Service<Service, Interface>()("@opencode/SessionExecution") {}

type InterruptReason = "user" | "shutdown"

export function terminal(exit: Exit.Exit<void, SessionRunner.RunError>, reason?: InterruptReason) {
  if (Exit.isSuccess(exit)) return { type: "succeeded" as const }
  if (Cause.hasInterrupts(exit.cause)) return { type: "interrupted" as const, reason: reason ?? "shutdown" }
  return { type: "failed" as const, error: toSessionError(Cause.squash(exit.cause)) }
}

/** Process-local execution: drains run in this process using the selected instance. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* SessionStore.Service
    const instances = yield* Instance.Service
    const bus = yield* Bus.Service
    const jobs = yield* Job.Service
    const inbox = yield* SessionInbox.Service
    const scope = yield* Effect.scope
    const db = (yield* Database.Service).db
    const reportLifecycle = <A>(sessionID: SessionSchema.ID, effect: Effect.Effect<A>) =>
      effect.pipe(
        Effect.tapCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.void
            : Effect.logError("Failed to publish Session execution lifecycle", cause).pipe(
                Effect.annotateLogs({ sessionID }),
              ),
        ),
        Effect.asVoid,
      )
    // Write-ahead claim: starting records the durable intent that a turn is in flight, in the same
    // transaction as the started event. Terminals release it — except shutdown interruption, which
    // preserves the claim so the next server start resumes the turn. A claim that survives with no
    // terminal is the signature of a process that died without teardown (crash, SIGKILL, eviction);
    // recovery is a property of the database, never of a shutdown hook that may not run.
    const claimOnCommit = (sessionID: SessionSchema.ID) => ({
      commit: () => store.claim(sessionID),
    })
    // The report coordinator is built first so the run coordinator's hooks can use it, while its
    // wake and draining dependencies bind late to the coordinator the hooks belong to.
    const holder: {
      coordinator?: SessionRunCoordinator.Coordinator<SessionSchema.ID, SessionRunner.RunError, InterruptReason>
    } = {}
    const wake = (sessionID: SessionSchema.ID) =>
      Effect.suspend(() => (holder.coordinator ? holder.coordinator.wake(sessionID) : Effect.void))
    const background = CodeModeJob.make(jobs, SessionSynthetic.make(store, inbox, wake), scope)
    const subagentReport = SubagentReport.make({
      store,
      jobs,
      inbox,
      wake,
      draining: Effect.suspend<ReadonlySet<SessionSchema.ID>, never, never>(() =>
        holder.coordinator ? holder.coordinator.draining : Effect.succeed(new Set<SessionSchema.ID>()),
      ),
    })
    // Why a Session's execution is being interrupted, read from the coordinator once it exists.
    let interruption: (sessionID: SessionSchema.ID) => InterruptReason | undefined = () => undefined
    const stoppedByUser = new Set<SessionSchema.ID>()
    // Stops a running execution as a user's stop, retiring its doorbells without resuming steering.
    const stop = (sessionID: SessionSchema.ID, reason: InterruptReason) =>
      db
        .transaction(() =>
          Effect.gen(function* () {
            if (!(yield* coordinator.isActive(sessionID)) || coordinator.interruption(sessionID)) return false
            yield* SessionInbox.retireWakes(db, sessionID)
            return yield* coordinator.interrupt(sessionID, reason)
          }),
        )
        .pipe(Effect.orDie)
    // Bound late, like the coordinator: it interrupts subagents through the same path as a stop.
    let stopDeclined: (sessionID: SessionSchema.ID) => Effect.Effect<void> = () => Effect.void
    const drain = Effect.fnUntraced(function* (
      sessionID: SessionSchema.ID,
      at: SessionRunner.Position,
      promotable: SessionInbox.Promotable,
    ): Effect.fn.Return<void, SessionRunner.RunError> {
      const session = yield* store.get(sessionID)
      if (!session) return yield* Effect.die(new Error(`Session not found: ${sessionID}`))
      const result = yield* SessionRunner.Service.use((runner) =>
        runner.drain({
          sessionID,
          at,
          promotable,
          interruption: () => interruption(sessionID),
          stopReason: () => stopDeclined(sessionID),
        }),
      ).pipe(
        Effect.provideServiceEffect(CodeModeJob.Current, background),
        instances.provide(session),
        Effect.tapCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.void
            : Effect.logError("Failed to drain Session", cause).pipe(Effect.annotateLogs({ sessionID })),
        ),
      )
      return yield* SessionRunner.DrainResult.$match(result, {
        Complete: () => Effect.void,
        Moved: (result) => drain(sessionID, result.at, promotable),
        Reloaded: (result) => drain(sessionID, result.at, promotable),
      })
    })
    // MoruDesk: subagents that ended a turn while their own subagents still work, until they report.
    const held = new Map<SessionSchema.ID, Deferred.Deferred<void, SessionRunner.RunError>>()
    const settled = (
      sessionID: SessionSchema.ID,
      exit: Exit.Exit<void, SessionRunner.RunError>,
      reason?: InterruptReason,
    ) =>
      reportLifecycle(
        sessionID,
        Effect.gen(function* () {
          const outcome = terminal(exit, reason)
          const byUser = stoppedByUser.delete(sessionID)
          if (outcome.type === "interrupted" && outcome.reason === "shutdown") {
            subagentReport.clear(sessionID)
            // Shutdown keeps the claim and the running Job row for restart continuity.
            yield* bus.publish(SessionEvent.Execution.Interrupted, { sessionID, reason: "shutdown" })
            return
          }
          if (outcome.type === "succeeded" && (yield* subagentReport.waiting(sessionID))) {
            if (!held.has(sessionID)) held.set(sessionID, Deferred.makeUnsafe())
            return yield* publishTerminal(bus, sessionID, outcome, subagentReport.hold(sessionID))
          }
          // Claim the Job generation before cancelling it so the settlement commit owns its outbox row.
          const settlement = yield* subagentReport.prepare(sessionID, outcome, byUser)
          if (outcome.type === "interrupted") yield* jobs.cancel(sessionID)
          yield* publishTerminal(bus, sessionID, outcome, settlement.commit)
          // Post-commit delivery is best effort: a retained outbox marker is recovered on the
          // next restart, and a delivery defect must not fail the settled hook.
          yield* settlement.deliver.pipe(
            Effect.ignoreCause({ log: "Error", message: "Subagent report delivery failed" }),
          )
          const waiter = held.get(sessionID)
          held.delete(sessionID)
          if (waiter) yield* Deferred.done(waiter, exit)
        }),
      )
    const coordinator = yield* SessionRunCoordinator.make<SessionSchema.ID, SessionRunner.RunError, InterruptReason>({
      started: (sessionID) =>
        reportLifecycle(
          sessionID,
          Effect.gen(function* () {
            // Bind before the started publication yields to SQLite so a cancel arriving during
            // that window still matches this generation.
            const before = yield* jobs.currentGeneration(sessionID)
            const event = yield* bus.publish(SessionEvent.Execution.Started, { sessionID }, claimOnCommit(sessionID))
            const bound = before?.running ? before : yield* jobs.currentGeneration(sessionID)
            subagentReport.started(sessionID, {
              startedSeq: event.durable.seq,
              boundGeneration: bound?.running ? bound.generation : undefined,
            })
          }),
        ),
      drain: (sessionID, force, promotable, continued) =>
        drain(sessionID, continued ? { _tag: "Continue", step: 1 } : { _tag: "Fresh", forced: force }, promotable),
      // One terminal observation per busy period, covering every coalesced drain.
      settled,
    })
    holder.coordinator = coordinator

    interruption = coordinator.interruption

    const interrupt: Interface["interrupt"] = (sessionID, options) =>
      Effect.gen(function* () {
        // The user stops pending doorbells along with the current execution. Serialize
        // their retirement with report acknowledgement; later notices get fresh wakes.
        // Marked first: the execution may settle before the stop returns.
        const marked = options?.byUser === true && !stoppedByUser.has(sessionID)
        if (marked) stoppedByUser.add(sessionID)
        const stopped = yield* stop(sessionID, "user")
        // MoruDesk: a subagent that waits for its turn, or for its own subagents, has no execution to stop, but its
        // parent waits for its report.
        const job = stopped || (yield* coordinator.isActive(sessionID)) ? undefined : yield* jobs.get(sessionID)
        const waited = job?.type === "subagent" && (yield* jobs.currentGeneration(sessionID))?.running === true
        if (waited) yield* settled(sessionID, Exit.interrupt(), "user")
        const interrupted = stopped || waited
        if (marked && !interrupted) stoppedByUser.delete(sessionID)
        if (!options?.resume) return interrupted
        // Resume steering input and between-turn control work from the interrupted
        // intent. Queued next-turn prompts stay parked: a steer-scoped drain never
        // promotes them, and a control item behind a queued prompt waits its turn.
        // Interruption acknowledges before cleanup settles, so this wake usually lands
        // on the stopping execution's doorbell and starts the successor at settle.
        // Reading the inbox concurrently with the dying drain is safe: delivery consumes
        // rows inside uninterruptible publications, so a steer row is either still
        // promotable here or was fully delivered and needs no resumption.
        // MoruDesk: what nobody asked this session to work on does not start it again. It is read with the next prompt.
        const session = options.byUser ? yield* store.get(sessionID) : undefined
        const reports = session !== undefined && SubagentUser.reports(session)
        const pending = (yield* SessionInbox.list(db, sessionID)).filter((item) => !SubagentUser.idle(item, reports))
        const next = SessionInbox.plan(pending, "control")
        if (next._tag === "Control" || next._tag === "Promote") yield* coordinator.wake(sessionID, "steer")
        return interrupted
      })

    // MoruDesk: a declined call ends the subagent's turn as a stop does, so what it started stops too. Left running, it
    // would wake the subagent with its report, and the parent would hear from it a second time. Nothing below reports:
    // marked as stopping until each has settled.
    stopDeclined = (sessionID) =>
      Effect.gen(function* () {
        const session = yield* store.get(sessionID)
        if (session && SubagentUser.reports(session)) {
          const below = new Set((yield* jobs.subagentsOf(sessionID)).map((id) => SessionSchema.ID.make(id)))
          // A set visits what is added to it on the way.
          for (const child of below)
            for (const id of yield* jobs.subagentsOf(child)) below.add(SessionSchema.ID.make(id))
          for (const child of below) CodeModeAgents.markStopping(child)
          const owned = (yield* jobs.backgroundJobs).filter(
            (job) => job.sessionID === sessionID && job.status === "running" && job.kind !== "subagent",
          )
          yield* Effect.forEach(owned, (job) => jobs.cancel(job.id, { quiet: true }), { discard: true })
          for (const child of below) {
            // As in SessionStopTree: one without an execution only has its job to end it.
            if (!(yield* coordinator.isActive(child))) yield* interrupt(child)
            yield* jobs.cancelSession(child, { quiet: true })
            yield* interrupt(child)
          }
          yield* Effect.forEach(below, (child) => coordinator.awaitIdle(child), { discard: true }).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                for (const child of below) CodeModeAgents.unmarkStopping(child)
              }),
            ),
            Effect.forkIn(scope),
          )
        }
        yield* stop(sessionID, "user")
      }).pipe(Effect.uninterruptible)

    return Service.of({
      active: coordinator.active,
      isActive: coordinator.isActive,
      interrupt,
      resume: (sessionID, options) =>
        Effect.gen(function* () {
          if (options?.report === "held" && !held.has(sessionID)) held.set(sessionID, Deferred.makeUnsafe())
          if (options?.report !== "held") yield* coordinator.run(sessionID, options)
          const waiter = options?.report ? held.get(sessionID) : undefined
          if (waiter) yield* Deferred.await(waiter)
        }),
      wake: coordinator.wake,
      awaitIdle: coordinator.awaitIdle,
    })
  }),
)

/** Publishes the terminal event with the settlement's atomic commit. */
function publishTerminal(
  bus: Bus.Interface,
  sessionID: SessionSchema.ID,
  outcome: ReturnType<typeof terminal>,
  commit: (seq: number) => Effect.Effect<void>,
) {
  if (outcome.type === "succeeded") return bus.publish(SessionEvent.Execution.Succeeded, { sessionID }, { commit })
  if (outcome.type === "interrupted") {
    return bus.publish(SessionEvent.Execution.Interrupted, { sessionID, reason: outcome.reason }, { commit })
  }
  return bus.publish(SessionEvent.Execution.Failed, { sessionID, error: outcome.error }, { commit })
}

export const node = makeGlobalNode({
  service: Service,
  layer,
  deps: [SessionStore.node, Instance.node, Bus.node, Database.node, Job.node, SessionInbox.node],
})

/** Low-level compatibility layer for callers that only need durable Session recording. */
export const noopLayer = Layer.succeed(
  Service,
  Service.of({
    active: Effect.succeed(new Set()),
    isActive: () => Effect.succeed(false),
    resume: () => Effect.void,
    wake: () => Effect.void,
    interrupt: () => Effect.succeed(false),
    awaitIdle: () => Effect.void,
  }),
)
