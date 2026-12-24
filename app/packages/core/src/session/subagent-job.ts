export * as SubagentJob from "./subagent-job.js"

import { Automation } from "@opencode/schema/automation"
import { Permission } from "@opencode/schema/permission"
import { Context, Deferred, Effect, Layer, Semaphore, Stream } from "effect"
import { Node } from "@opencode/util/effect/app-node"
import type { LayerNode } from "@opencode/util/effect/layer-node"
import { Bus } from "../bus.js"
import { Config } from "../config.js"
import type { Entry } from "@opencode/schema/config"
import { Instance } from "../instance/service.js"
import { Job } from "../job.js"
import { SessionEvent } from "./event.js"
import { SessionExecution } from "./execution.js"
import type { SessionSchema } from "./schema.js"
import { SessionStore } from "./store.js"
import { SubagentUser } from "./subagent-user.js"

type Recovery = Extract<Job.Recovery, { kind: "subagent" }>

/** MoruDesk: how many subagents of one conversation work at once, at any depth. The rest wait for their turn. */
const CONCURRENCY = 3

/** MoruDesk: how many subagents of one conversation may work or wait. Keeps a model from starting them without end. */
export const MAX = 20

/**
 * How long a request waits before its child leaves its place. The app answers most requests itself, at once, in the auto
 * mode; leaving for those would start another child at every command, and the limit would hold nobody back.
 */
const ASKING_AFTER = "3 seconds"

export interface Interface {
  readonly start: (
    recovery: Recovery,
    options?: {
      readonly notificationID?: Job.Background["notificationID"]
      /** Restart recovery continues the child's interrupted turn. */
      readonly continued?: boolean
      /** The child starts when fewer than the limit work. Only a new child waits. */
      readonly queue?: boolean
      /** The child already waits for its own subagents, so it is not started. */
      readonly held?: boolean
    },
  ) => Effect.Effect<Job.Info>
  /** Whether a child still waits for its turn. */
  readonly queued: (childID: SessionSchema.ID) => Effect.Effect<boolean>
  /** Subagents that work or wait in the conversation a session belongs to. */
  readonly count: (sessionID: SessionSchema.ID) => Effect.Effect<number>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/SubagentJob") {}

type Waiter = {
  readonly id: SessionSchema.ID
  readonly root: SessionSchema.ID
  readonly limit: number
  readonly turn: Deferred.Deferred<void>
}

const make = Effect.gen(function* () {
  const execution = yield* SessionExecution.Service
  const jobs = yield* Job.Service
  const store = yield* SessionStore.Service
  const instances = yield* Instance.Service
  const bus = yield* Bus.Service
  const scope = yield* Effect.scope
  // Jobs outlive the plugin that launched them. Fork with the global context too, rather
  // than retaining the caller's location.
  const context = yield* Effect.context<never>()

  const waiters = new Map<SessionSchema.ID, Waiter>()
  // Children given their turn whose execution may not have started yet.
  const starting = new Set<SessionSchema.ID>()
  // Open requests of each session, and whether each has waited long enough to be waiting on a person. The session uses
  // no model meanwhile, so another child may work.
  const requests = new Map<SessionSchema.ID, Map<string, boolean>>()
  const asking = (id: SessionSchema.ID) => [...(requests.get(id)?.values() ?? [])].some((waited) => waited)
  const lock = Semaphore.makeUnsafe(1)

  const rootOf = Effect.fnUntraced(function* (sessionID: SessionSchema.ID) {
    const seen = new Set<SessionSchema.ID>()
    let current = sessionID
    while (!seen.has(current) && !Automation.isRunSession(current)) {
      seen.add(current)
      const parentID: SessionSchema.ID | undefined = (yield* store.get(current))?.parentID
      if (!parentID) break
      current = parentID
    }
    return current
  })

  /** Gives waiting children their turn, first come first served. */
  const advance = lock.withPermits(1)(
    Effect.gen(function* () {
      if (waiters.size === 0) return
      const working = new Map<SessionSchema.ID, number>()
      for (const id of new Set([...(yield* execution.active), ...starting])) {
        if (asking(id)) continue
        const session = yield* store.get(id)
        if (!session || !SubagentUser.reports(session)) continue
        const root = yield* rootOf(id)
        working.set(root, (working.get(root) ?? 0) + 1)
      }
      for (const waiter of [...waiters.values()]) {
        const count = working.get(waiter.root) ?? 0
        if (count >= waiter.limit || !waiters.delete(waiter.id)) continue
        working.set(waiter.root, count + 1)
        starting.add(waiter.id)
        yield* Deferred.succeed(waiter.turn, undefined)
      }
    }),
  )

  yield* bus
    .subscribe([
      SessionEvent.Execution.Started,
      SessionEvent.Execution.Succeeded,
      SessionEvent.Execution.Failed,
      SessionEvent.Execution.Interrupted,
      Permission.Event.Asked,
      Permission.Event.Replied,
    ])
    .pipe(
      Stream.runForEach((event) =>
        Effect.gen(function* () {
          const sessionID = event.data.sessionID
          if (event.type === "permission.asked") {
            const id = event.data.id
            requests.set(sessionID, new Map([...(requests.get(sessionID) ?? []), [id, false]]))
            yield* Effect.sleep(ASKING_AFTER).pipe(
              Effect.andThen(
                Effect.suspend(() => {
                  const open = requests.get(sessionID)
                  if (!open?.has(id)) return Effect.void
                  open.set(id, true)
                  return advance
                }),
              ),
              Effect.forkIn(scope),
            )
            return
          }
          if (event.type === "permission.replied") {
            const open = requests.get(sessionID)
            open?.delete(event.data.requestID)
            if (open?.size === 0) requests.delete(sessionID)
            return
          }
          if (event.type === "session.execution.started") {
            starting.delete(sessionID)
            // A user who talks to a waiting child starts it, and its job joins that execution.
            const waiter = waiters.get(sessionID)
            if (!waiter || !waiters.delete(sessionID)) return
            yield* Deferred.succeed(waiter.turn, undefined)
            return
          }
          requests.delete(sessionID)
          starting.delete(sessionID)
          // The terminal event comes just before the execution ends.
          if (waiters.size > 0)
            yield* execution.awaitIdle(sessionID).pipe(Effect.andThen(advance), Effect.forkIn(scope))
        }),
      ),
      Effect.forkIn(scope, { startImmediately: true }),
    )

  const enqueue = Effect.fnUntraced(function* (childID: SessionSchema.ID) {
    const child = yield* store.get(childID)
    if (!child) return
    const entries = yield* Config.Service.use((config) => config.entries()).pipe(
      instances.provide(child),
      Effect.orElseSucceed((): Entry[] => []),
    )
    const waiter: Waiter = {
      id: childID,
      root: yield* rootOf(childID),
      limit: Config.latest(entries, "experimental")?.subagent_concurrency ?? CONCURRENCY,
      turn: Deferred.makeUnsafe(),
    }
    waiters.set(childID, waiter)
    yield* advance
    return waiter
  })

  return Service.of({
    start: (recovery, options) =>
      Effect.gen(function* () {
        const id = recovery.childSessionID
        const waiter = options?.queue ? yield* enqueue(id) : undefined
        if (
          !waiter &&
          !options?.held &&
          (yield* jobs.get(id))?.status !== "running" &&
          !(yield* execution.isActive(id))
        )
          starting.add(id)
        const turn = waiter
          ? Deferred.await(waiter.turn).pipe(
              Effect.andThen(jobs.setQueued(id, false)),
              Effect.onInterrupt(() => Effect.sync(() => waiters.delete(id))),
            )
          : Effect.void
        const info = yield* jobs.start({
          id,
          type: "subagent",
          title: recovery.description,
          metadata: options?.notificationID === undefined ? {} : undefined,
          recovery,
          notificationID: options?.notificationID,
          background: true,
          run: turn.pipe(
            Effect.andThen(
              execution.resume(id, { continued: options?.continued, report: options?.held ? "held" : "next" }),
            ),
            // Only an explicit caller cancel releases the child's claim. A server shutdown
            // interrupts this job but must leave the child resumable on the next start.
            Effect.onInterrupt(() =>
              jobs
                .isCancelled(id)
                .pipe(Effect.flatMap((cancelled) => (cancelled ? execution.interrupt(id) : Effect.void))),
            ),
            Effect.ensuring(Effect.suspend(() => (starting.delete(id) ? advance : Effect.void))),
            Effect.as(""),
          ),
        })
        if (waiters.has(id)) yield* jobs.setQueued(id, true)
        // Its turn may have come meanwhile.
        if (!waiters.has(id)) yield* jobs.setQueued(id, false)
        return info
      }).pipe(Effect.uninterruptible, Effect.setContext(context)),
    queued: (childID) => Effect.sync(() => waiters.has(childID)),
    count: Effect.fn("SubagentJob.count")(function* (sessionID) {
      const root = yield* rootOf(sessionID)
      const roots = yield* Effect.forEach(yield* jobs.runningBackground, (recovery) =>
        recovery.kind === "subagent" ? rootOf(recovery.childSessionID) : Effect.undefined,
      )
      return roots.filter((item) => item === root).length
    }),
  })
})

export const layer = Layer.effect(Service, make)

export const node: LayerNode.Provider<Service, never, typeof Node.tags.values.global> = Node.makeGlobalNode({
  service: Service,
  layer,
  deps: [SessionExecution.node, Job.node, SessionStore.node, Instance.node, Bus.node],
})
