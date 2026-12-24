import { describe, expect } from "bun:test"
import path from "path"
import { sql } from "drizzle-orm"
import { AI, LanguageModel, type LLMRequest } from "@opencode/ai/effect"
import { OpenAIChat } from "@opencode/ai/internal/protocols"
import { TestLLM } from "@opencode/ai/testing"
import { Agent } from "@opencode/core/agent"
import { Bus } from "@opencode/core/bus"
import { Database } from "@opencode/core/database/database"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { LayerNodePlatform } from "@opencode/core/effect/app-node-platform"
import { Job } from "@opencode/core/job"
import { JobTable } from "@opencode/core/job/sql"
import { KV } from "@opencode/core/kv"
import { Location } from "@opencode/core/location"
import { LocationServiceMap } from "@opencode/core/location-service-map"
import { Plugin } from "@opencode/core/plugin"
import { PluginSupervisor } from "@opencode/core/plugin/supervisor"
import { Provider } from "@opencode/core/provider"
import { AbsolutePath } from "@opencode/core/schema"
import { Session } from "@opencode/core/session"
import { SessionExecution } from "@opencode/core/session/execution"
import { SessionEvent } from "@opencode/core/session/event"
import { SessionRestart } from "@opencode/core/session/execution/restart"
import { SessionInbox } from "@opencode/core/session/inbox"
import { SessionMessage } from "@opencode/core/session/message"
import { SessionRunnerModel } from "@opencode/core/session/runner/model"
import { SessionTable } from "@opencode/core/session/sql"
import { SessionStore } from "@opencode/core/session/store"
import { SubagentJob } from "@opencode/core/session/subagent-job"
import { RipgrepBinary } from "@opencode/core/ripgrep/binary"
import { Shell } from "@opencode/core/shell"
import { ShellTool } from "@opencode/core/tool/plugin/shell"
import { SubagentTool } from "@opencode/core/tool/plugin/subagent"
import { Tool } from "@opencode/core/tool"
import { Config } from "@opencode/core/config"
import { Environment } from "@opencode/core/environment/index"
import { FileAccess } from "@opencode/core/file-access"
import { Flag } from "@opencode/core/flag"
import { Model } from "@opencode/core/model"
import { Permission } from "@opencode/core/permission"
import { PluginHooks } from "@opencode/core/plugin/hooks"
import { ShellSelect } from "@opencode/core/shell/select"
import { makeGlobalNode, makeLocationNode } from "@opencode/util/effect/app-node"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { Global } from "@opencode/util/global"
import { Context, Deferred, Effect, Exit, Fiber, Layer, Logger, Ref, Schedule, Schema, Scope, Stream } from "effect"
import { TestClock } from "effect/testing"
import { tempGlobalLayer } from "./fixture/global"
import { offlineModels } from "./fixture/models"
import { tmpdirScoped } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"
import { executeTool, registerToolPlugin, toolIdentity } from "./lib/tool"

const e2e = testEffect(Layer.empty)

const pluginSupervisor = makeLocationNode({
  name: "test/subagent-idle-plugins",
  layer: Layer.effectDiscard(
    Effect.gen(function* () {
      const hooks = yield* PluginHooks.Service
      yield* registerToolPlugin(
        SubagentTool.Plugin,
        { session: { hook: (name, callback) => hooks.register("session", name, callback) } },
        (name, callback) => hooks.register("tool", name, callback),
      )
      yield* registerToolPlugin(ShellTool.Plugin)
    }),
  ),
  deps: [
    Agent.node,
    Config.node,
    Environment.node,
    FileAccess.node,
    Flag.node,
    Job.node,
    Location.node,
    Model.node,
    Permission.node,
    PluginHooks.node,
    Session.node,
    Shell.node,
    RipgrepBinary.node,
    ShellSelect.node,
    Bus.node,
    SubagentJob.node,
    Tool.node,
  ],
})

const nodes = LayerNode.group([
  Database.node,
  Bus.node,
  Job.node,
  Session.node,
  SessionExecution.node,
  SessionRestart.node,
  LocationServiceMap.node,
  SessionStore.node,
  KV.node,
])

const modelLayer = Layer.succeed(
  SessionRunnerModel.Service,
  SessionRunnerModel.Service.of({
    select: (session) => Effect.fail(new SessionRunnerModel.ModelNotSelectedError({ sessionID: session.id })),
    resolve: (_session, _available, request) =>
      Effect.succeed(
        SessionRunnerModel.resolved(
          LanguageModel.make({
            id: request.agent,
            provider: "test",
            api: OpenAIChat.api.with({ baseURL: "https://api.openai.com/v1", metadataKey: "openai" }),
          }),
          {
            capabilities: { tools: true, input: ["text"], output: ["text"] },
            cost: [],
            limit: { context: 200_000, output: 32_000 },
          },
        ),
      ),
  }),
)

const llmLayer = TestLLM.testLayer({ fallback: TestLLM.text("parent ack", "parent-ack") })

/** Dies on the first synthetic admission, as if the process died after the child's terminal commit. */
const crashInbox = (crashed: Deferred.Deferred<void>) =>
  makeGlobalNode({
    service: SessionInbox.Service,
    layer: Layer.effect(
      SessionInbox.Service,
      (SessionInbox.make() as unknown as Effect.Effect<SessionInbox.Interface>).pipe(
        Effect.map((inner) => {
          // Capture the original method before overriding the same object; calling `inner.admit`
          // from the wrapper would recurse into itself.
          const original = inner.admit
          const fired = Ref.makeUnsafe(false)
          const admit = (request: {
            readonly id: SessionMessage.ID
            readonly sessionID: Session.ID
            readonly item: SessionInbox.Item
          }) =>
            Effect.gen(function* () {
              if (request.item.type === "synthetic" && !(yield* Ref.get(fired))) {
                yield* Ref.set(fired, true)
                yield* Deferred.succeed(crashed, undefined)
                return yield* Effect.die(new Error("simulated crash before subagent report delivery"))
              }
              return yield* original(request)
            })
          return Object.assign(inner, { admit })
        }),
      ),
    ),
    deps: [Database.node, Bus.node],
  })

/** Holds the first subagent report admission until released, keeping its child in the settlement window. */
const holdInbox = (reached: Deferred.Deferred<void>, release: Deferred.Deferred<void>) =>
  makeGlobalNode({
    service: SessionInbox.Service,
    layer: Layer.effect(
      SessionInbox.Service,
      (SessionInbox.make() as unknown as Effect.Effect<SessionInbox.Interface>).pipe(
        Effect.map((inner) => {
          const original = inner.admit
          const held = Ref.makeUnsafe(false)
          const admit = (request: {
            readonly id: SessionMessage.ID
            readonly sessionID: Session.ID
            readonly item: SessionInbox.Item
          }) =>
            Effect.gen(function* () {
              if (request.item.type === "synthetic" && !(yield* Ref.getAndSet(held, true))) {
                yield* Deferred.succeed(reached, undefined)
                yield* Deferred.await(release)
              }
              return yield* original(request)
            })
          return Object.assign(inner, { admit })
        }),
      ),
    ),
    deps: [Database.node, Bus.node],
  })

type InboxNode = ReturnType<typeof crashInbox>

// Keep the SQLite image at acknowledgement, before the caller can ring the parent's doorbell.
const snapshotOnAck = (file: string) =>
  makeGlobalNode({
    service: Job.Service,
    deps: [Database.node],
    layer: Layer.effect(
      Job.Service,
      Effect.gen(function* () {
        const jobs = yield* Job.make
        const database = yield* Database.Service
        return Job.Service.of({
          ...jobs,
          completeBackground: (...args) =>
            jobs
              .completeBackground(...args)
              .pipe(Effect.andThen(database.db.run(sql`VACUUM INTO ${file}`).pipe(Effect.orDie)), Effect.asVoid),
        })
      }),
    ),
  })

type Response = TestLLM.Response

const script = (responses: Record<string, ReadonlyArray<ReturnType<typeof TestLLM.text>>>) => {
  const queues = new Map(Object.entries(responses).map(([agent, queue]) => [agent, [...queue]]))
  return (request: { readonly model: { readonly id: string } }) => {
    const next = queues.get(request.model.id)?.shift()
    if (next) return next
    return TestLLM.text("unexpected request", "unexpected")
  }
}

const boot = (
  scope: Scope.Scope,
  input: {
    readonly database: string
    readonly global: Context.Context<Global.Service>
    readonly llm: Context.Context<AI.Service>
    readonly inbox?: InboxNode
    readonly snapshotOnAck?: string
  },
) =>
  Effect.gen(function* () {
    const context = yield* Layer.buildWithScope(
      AppNodeBuilder.build(nodes, [
        Database.node.replace(Database.configured({ path: input.database })),
        Global.node.replace(Layer.succeedContext(input.global)),
        offlineModels,
        PluginSupervisor.node.replace(pluginSupervisor),
        LayerNodePlatform.aiClient.replace(Layer.succeedContext(input.llm)),
        SessionRunnerModel.node.replace(modelLayer),
        ...(input.inbox ? [SessionInbox.node.replace(input.inbox)] : []),
        ...(input.snapshotOnAck ? [Job.node.replace(snapshotOnAck(input.snapshotOnAck))] : []),
      ]),
      scope,
    )
    return {
      context,
      sessions: Context.get(context, Session.Service),
      execution: Context.get(context, SessionExecution.Service),
      jobs: Context.get(context, Job.Service),
      restart: Context.get(context, SessionRestart.Service),
      database: Context.get(context, Database.Service),
      store: Context.get(context, SessionStore.Service),
      locations: Context.get(context, LocationServiceMap.Service),
    }
  })

type HarnessInput = {
  readonly snapshotOnAck?: string
  readonly config?: Record<string, unknown>
  readonly database?: string
  readonly inbox?: InboxNode
}

const setup = Effect.fnUntraced(function* (input?: HarnessInput) {
  const dir = yield* tmpdirScoped()
  if (input?.config)
    yield* Effect.promise(() => Bun.write(path.join(dir.path, "opencode.json"), JSON.stringify(input.config)))
  const location = Location.Ref.make({ directory: AbsolutePath.make(dir.path) })
  const global = yield* Layer.buildWithScope(tempGlobalLayer, yield* Effect.scope)
  const llmContext = yield* Layer.buildWithScope(llmLayer, yield* Effect.scope)
  return {
    dir,
    location,
    global,
    llmContext,
    llm: Context.get(llmContext, TestLLM.Test),
    database: input?.database ?? ":memory:",
  }
})

const prepareLocation = (
  app: { readonly locations: Context.Service.Shape<typeof LocationServiceMap.Service> },
  location: Location.Ref,
) =>
  Effect.gen(function* () {
    yield* Plugin.Service.use((plugins) => plugins.awaitActivation).pipe(Effect.provide(app.locations.get(location)))
    yield* Agent.Service.use((agents) =>
      agents.transform((editor) => {
        for (const id of ["build", "reviewer", "fallback"]) {
          editor.update(Agent.ID.make(id), (agent) => {
            agent.permissions.push({ action: "*", resource: "*", effect: "allow" })
          })
        }
        editor.update(toolIdentity.agent, (agent) => {
          agent.mode = "primary"
        })
        for (const id of ["reviewer", "fallback"]) {
          editor.update(Agent.ID.make(id), (agent) => {
            agent.mode = "subagent"
            agent.permissions.push({ action: "subagent", resource: "*", effect: "allow" })
          })
        }
        editor.update(Agent.ID.make("wide"), (agent) => {
          agent.mode = "subagent"
          agent.permissions.push({ action: "*", resource: "*", effect: "allow" })
        })
      }),
    ).pipe(Effect.provide(app.locations.get(location)))
  })

const harness = Effect.fnUntraced(function* (input?: HarnessInput) {
  const base = yield* setup(input)
  const app = yield* boot(yield* Effect.scope, {
    database: base.database,
    global: base.global,
    llm: base.llmContext,
    inbox: input?.inbox,
    snapshotOnAck: input?.snapshotOnAck,
  })
  yield* prepareLocation(app, base.location)
  const registry = yield* Tool.Service.pipe(Effect.provide(app.locations.get(base.location)))
  const parent = yield* app.sessions.create({
    location: base.location,
    model: Model.Ref.make({ id: Model.ID.make("parent"), providerID: Provider.ID.make("test") }),
  })
  const call = (id: string, input: Record<string, unknown> = {}, sessionID = parent.id) =>
    executeTool(registry, {
      sessionID,
      ...toolIdentity,
      call: {
        type: "tool-call" as const,
        id,
        name: SubagentTool.name,
        input: { agent: "reviewer", description: "review", prompt: "review this", ...input },
      },
    })
  return { ...base, ...app, registry, parent, call }
})

const outputSessionID = (value: unknown) =>
  Schema.decodeUnknownSync(Schema.Struct({ sessionID: Session.ID }))(value).sessionID

type Task = Response | ((release: Deferred.Deferred<void>) => Response)

/** Answers each subagent by the "task-…" its prompt names first, so any number can run in any order. */
const tasks = (steps: Record<string, ReadonlyArray<Task>>) => {
  const queues = new Map(Object.entries(steps).map(([name, queue]) => [name, [...queue]]))
  const release = Object.fromEntries(Object.keys(steps).map((name) => [name, Deferred.makeUnsafe<void>()]))
  const started: string[] = []
  const serve = (request: LLMRequest): Response => {
    if (request.model.id === "build") return TestLLM.text("parent ack", "parent")
    const name = JSON.stringify(request.messages).match(/task-\w+/)?.[0] ?? "unknown"
    started.push(name)
    const next = queues.get(name)?.shift()
    if (!next) return TestLLM.text(`unexpected ${name}`, "unexpected")
    return typeof next === "function" ? next(release[name]!) : next
  }
  return {
    serve,
    started,
    release: (name: string) => Deferred.succeed(release[name]!, undefined),
    /** Tasks the model has been asked about so far, once `count` requests came in and nothing else follows. */
    settled: (count: number) =>
      Effect.sync(() => started.length).pipe(
        Effect.repeat({ until: (length) => length >= count, times: 500, schedule: Schedule.spaced(20) }),
        Effect.andThen(Effect.sleep(150)),
        Effect.map(() => [...started]),
      ),
  }
}

const when = (response: ReturnType<typeof TestLLM.text>) => (release: Deferred.Deferred<void>) =>
  Stream.unwrap(Deferred.await(release).pipe(Effect.as(Stream.fromIterable(response))))

const nested = (id: string, prompt: string, agent = "fallback") =>
  TestLLM.toolCall(id, SubagentTool.name, { agent, description: prompt, prompt })

const deliveredReports = (app: { readonly sessions: Session.Interface }, sessionID: Session.ID) =>
  app.sessions
    .context(sessionID)
    .pipe(
      Effect.map((messages) =>
        messages.flatMap((message) =>
          message.type === "synthetic" && message.metadata?.source === "subagent"
            ? [{ id: message.id, text: message.text, metadata: message.metadata }]
            : [],
        ),
      ),
    )

const claims = (app: { readonly database: Database.Interface }) =>
  app.database.db
    .select({ id: SessionTable.id, claimed: SessionTable.time_suspended })
    .from(SessionTable)
    .all()
    .pipe(
      Effect.orDie,
      Effect.map((rows) => Object.fromEntries(rows.map((row) => [row.id, row.claimed !== null]))),
    )

const waitForReports = Effect.fnUntraced(function* (
  app: { readonly sessions: Session.Interface },
  sessionID: Session.ID,
  count: number,
) {
  const reports = yield* deliveredReports(app, sessionID).pipe(
    Effect.repeat({ until: (reports) => reports.length >= count, times: 500, schedule: Schedule.spaced(20) }),
  )
  expect(
    reports.length,
    `Session ${sessionID}: expected at least ${count} reports, got ${reports.length}`,
  ).toBeGreaterThanOrEqual(count)
  yield* app.sessions.wait(sessionID)
})

describe("Code Mode session jobs", () => {
  const launch = Effect.fnUntraced(function* (enabled: boolean) {
    const h = yield* harness({ config: { experimental: { full_codemode: enabled } } })
    const started = yield* Deferred.make<void>()
    const release = yield* Deferred.make<void>()
    yield* h.registry.transform((editor) =>
      editor.add({
        name: "hold",
        description: "Wait for release",
        input: Schema.Struct({}),
        execute: () =>
          Deferred.succeed(started, undefined).pipe(
            Effect.andThen(Deferred.await(release)),
            Effect.as({ content: "done" }),
          ),
      }),
    )
    yield* h.llm.push(
      TestLLM.toolCall("call-execute", "execute", {
        code: 'const prefix = "result: "; return prefix + await tools.hold({})',
      }),
      TestLLM.text("Finished the step", "receipt"),
      TestLLM.text("Received the result", "ack"),
    )
    yield* h.sessions.prompt({ sessionID: h.parent.id, text: "Run the script" })
    yield* Deferred.await(started)
    const state = h.sessions
      .context(h.parent.id)
      .pipe(
        Effect.map((messages) =>
          messages
            .flatMap((message) => (message.type === "assistant" ? message.content : []))
            .find((part) => part.type === "tool" && part.id === "call-execute"),
        ),
      )
    return { h, state, release: Deferred.succeed(release, undefined), idle: h.sessions.wait(h.parent.id) }
  })

  for (const [name, enabled] of [
    ["a fast script returns normally", true],
    ["a slow script stays in the foreground with the flag off", false],
  ] as const) {
    e2e.effect(name, () =>
      Effect.gen(function* () {
        const s = yield* launch(enabled)
        if (!enabled) {
          yield* TestClock.adjust("121 seconds")
          expect(yield* s.state).toMatchObject({ state: { status: "running" } })
        }
        yield* s.release
        yield* s.idle
        expect(yield* s.state).toMatchObject({
          state: { status: "completed", content: [{ type: "text", text: "result: done" }] },
        })
        expect(yield* s.h.jobs.pendingBackground).toEqual([])
      }),
    )
  }

  e2e.effect("a slow script returns a receipt, then wakes its session with the result", () =>
    Effect.gen(function* () {
      const s = yield* launch(true)
      yield* TestClock.adjust("2 minutes")
      yield* s.idle
      const [job] = yield* s.h.jobs.pendingBackground
      expect(job).toMatchObject({ status: "running", recovery: { kind: "codemode", sessionID: s.h.parent.id } })
      expect(yield* s.state).toMatchObject({
        state: {
          status: "completed",
          content: [
            {
              type: "text",
              text: `Script ${job.id} is still running after 2 minutes and moved to the background. Its result will arrive as a <background-result> message, even after you end your turn. Do other work or end your turn; don't poll or run it again.`,
            },
          ],
        },
      })
      const delivered = yield* Context.get(s.h.context, Bus.Service)
        .subscribe(SessionEvent.InboxDelivered)
        .pipe(
          Stream.filter((event) => event.data.inboxID === job.notificationID),
          Stream.runHead,
          Effect.forkScoped({ startImmediately: true }),
        )
      yield* s.release
      yield* Fiber.join(delivered)
      yield* s.idle
      expect(yield* s.h.jobs.pendingBackground).toEqual([])
      const text = `<background-result kind="codemode" id="${job.id}" state="completed">\nresult: done\n</background-result>`
      expect((yield* s.h.llm.requests()).at(-1)?.messages).toContainEqual(
        expect.objectContaining({ content: expect.arrayContaining([expect.objectContaining({ type: "text", text })]) }),
      )
    }),
  )
})

describe("subagent idle reports end to end", () => {
  e2e.live(
    "reports immediately with running background work and again after the shell exits",
    () =>
      Effect.gen(function* () {
        const h = yield* harness()
        const release = path.join(h.dir.path, "release")
        const command =
          process.platform === "win32"
            ? `while (!(Test-Path -LiteralPath '${release}')) { Start-Sleep -Milliseconds 25 }; Write-Output done`
            : `while [ ! -e '${release}' ]; do sleep 0.025; done; printf done`
        yield* h.llm.serve(
          script({
            reviewer: [
              TestLLM.toolCall("call-shell", "shell", { command, background: true }),
              TestLLM.text("Started tests", "turn-1"),
              TestLLM.text("Tests green", "turn-2"),
            ],
            build: [TestLLM.text("parent ack", "parent-1"), TestLLM.text("parent ack", "parent-2")],
          }),
        )

        const launched = yield* h.call("call-launch")
        expect(launched).toMatchObject({ status: "completed", metadata: { status: "running" } })

        yield* waitForReports(h, h.parent.id, 1)
        const first = yield* deliveredReports(h, h.parent.id)
        expect(first).toHaveLength(1)
        expect(first[0]?.text).toContain(
          `<background-result kind="subagent" sessionID="${outputSessionID(launched.metadata)}" state="running"`,
        )
        expect(first[0]?.metadata?.state).toBe("completed")
        expect(first[0]!.text).toContain("Started tests")
        expect(first[0]!.text).toContain("Background work still running:\n- shell (")
        expect(first[0]!.text).toContain(command)

        yield* Effect.promise(() => Bun.write(release, "go"))
        yield* waitForReports(h, h.parent.id, 2)
        const second = yield* deliveredReports(h, h.parent.id)
        expect(second).toHaveLength(2)
        expect(second[1]!.id).not.toBe(first[0]!.id)
        expect(second[1]?.text).toContain(
          `<background-result kind="subagent" sessionID="${outputSessionID(launched.metadata)}" state="completed"`,
        )
        expect(second[1]?.metadata?.state).toBe("completed")
        expect(second[1]!.text).toContain("Tests green")
        expect(second[1]!.text).not.toContain("Started tests")
        expect(second[1]!.text).not.toContain("Background work still running:")
        expect(yield* h.jobs.pendingBackground).toEqual([])
      }),
    30_000,
  )

  e2e.live(
    "reports every directly prompted busy period on a finished background child",
    () =>
      Effect.gen(function* () {
        const h = yield* harness()
        const quote = "The report used this heading:\n\nBackground work still running:\n- shell (sh_1): bun test"
        yield* h.llm.serve(
          script({
            reviewer: [
              TestLLM.text(quote, "turn-1"),
              TestLLM.text("second answer", "turn-2"),
              TestLLM.text("third answer", "turn-3"),
            ],
            build: [TestLLM.text("parent ack", "parent-1"), TestLLM.text("parent ack", "parent-2")],
          }),
        )
        const launched = yield* h.call("call-launch")
        const childID = outputSessionID(launched.metadata)
        yield* waitForReports(h, h.parent.id, 1)
        const text = `<background-result kind="subagent" sessionID="${childID}" state="completed" description="review">\n${quote}\n</background-result>`
        expect((yield* deliveredReports(h, h.parent.id))[0]).toMatchObject({
          text,
          metadata: { source: "subagent", childID, agent: "reviewer", state: "completed" },
        })
        const parent = (yield* h.llm.requests()).find((request) => request.model.id === "build")
        expect(parent?.messages).toContainEqual(
          expect.objectContaining({
            content: expect.arrayContaining([expect.objectContaining({ type: "text", text })]),
          }),
        )
        yield* h.sessions.wait(childID)
        yield* h.jobs.wait({ id: childID })

        yield* h.sessions.prompt({ sessionID: childID, text: "Follow up" })
        yield* waitForReports(h, h.parent.id, 2)
        const second = (yield* deliveredReports(h, h.parent.id))[1]!
        expect(second.text).toContain("second answer")
        expect(second.text).not.toContain(quote)

        yield* h.sessions.prompt({ sessionID: childID, text: "Follow up again" })
        yield* waitForReports(h, h.parent.id, 3)
        const third = (yield* deliveredReports(h, h.parent.id))[2]!
        expect(third.text).toContain("third answer")
        expect(third.text).not.toContain("second answer")
        const ids = (yield* deliveredReports(h, h.parent.id)).map((report) => report.id)
        expect(new Set(ids).size).toBe(3)
        expect(yield* h.jobs.pendingBackground).toEqual([])
      }),
    30_000,
  )

  e2e.live(
    "reports once for each background follow-up to an idle child",
    () =>
      Effect.gen(function* () {
        const h = yield* harness()
        yield* h.llm.serve(
          script({
            reviewer: [
              TestLLM.text("first answer", "turn-1"),
              TestLLM.text("second answer", "turn-2"),
              TestLLM.text("third answer", "turn-3"),
            ],
            build: [TestLLM.text("parent ack", "parent-1"), TestLLM.text("parent ack", "parent-2")],
          }),
        )
        const launched = yield* h.call("call-launch")
        const childID = outputSessionID(launched.metadata)
        yield* waitForReports(h, h.parent.id, 1)
        yield* h.sessions.wait(childID)
        yield* h.jobs.wait({ id: childID })

        const second = yield* h.call("call-follow-up", { sessionID: childID })
        expect(second).toMatchObject({ metadata: { sessionID: childID, status: "running" } })
        yield* waitForReports(h, h.parent.id, 2)
        expect((yield* deliveredReports(h, h.parent.id))[1]!.text).toContain("second answer")

        const third = yield* h.call("call-follow-up-again", { sessionID: childID })
        expect(third).toMatchObject({ metadata: { sessionID: childID, status: "running" } })
        yield* waitForReports(h, h.parent.id, 3)
        expect((yield* deliveredReports(h, h.parent.id))[2]!.text).toContain("third answer")
        expect(yield* h.jobs.pendingBackground).toEqual([])
      }),
    30_000,
  )

  e2e.live(
    "a follow-up sent while the child settles reports once and leaves no outbox row",
    () =>
      Effect.gen(function* () {
        const reached = yield* Deferred.make<void>()
        const release = yield* Deferred.make<void>()
        const h = yield* harness({ inbox: holdInbox(reached, release) })
        yield* h.llm.serve(
          script({
            reviewer: [TestLLM.text("first answer", "turn-1"), TestLLM.text("second answer", "turn-2")],
            build: [TestLLM.text("parent ack", "parent-1"), TestLLM.text("parent ack", "parent-2")],
          }),
        )
        const launched = yield* h.call("call-launch")
        const childID = outputSessionID(launched.metadata)
        // The child's turn ended and its report is being delivered: it still owns its execution.
        yield* Deferred.await(reached)
        expect(yield* h.execution.isActive(childID)).toBe(true)

        const followUp = yield* h.call("call-follow-up", { sessionID: childID })
        expect(followUp).toMatchObject({ metadata: { sessionID: childID, status: "running" } })
        yield* Deferred.succeed(release, undefined)

        yield* waitForReports(h, h.parent.id, 2)
        yield* h.sessions.wait(childID)
        yield* h.jobs.wait({ id: childID })
        yield* h.sessions.wait(h.parent.id)
        const reports = yield* deliveredReports(h, h.parent.id)
        expect(reports.map((report) => report.text.includes("second answer"))).toEqual([false, true])
        expect(yield* h.jobs.pendingBackground).toEqual([])

        // Nothing is left for a restart to replay as another report.
        yield* h.restart.resumeSuspendedSessions
        yield* h.sessions.wait(h.parent.id)
        expect(yield* deliveredReports(h, h.parent.id)).toHaveLength(2)
      }),
    30_000,
  )

  e2e.live(
    "nested subagents report one level at a time",
    () =>
      Effect.gen(function* () {
        const h = yield* harness({
          config: {
            experimental: { subagent_depth: 2 },
            permissions: [{ action: "*", resource: "*", effect: "allow" }],
          },
        })
        const release = path.join(h.dir.path, "release")
        const command =
          process.platform === "win32"
            ? `while (!(Test-Path -LiteralPath '${release}')) { Start-Sleep -Milliseconds 25 }; Write-Output done`
            : `while [ ! -e '${release}' ]; do sleep 0.025; done; printf done`
        yield* h.llm.serve(
          script({
            reviewer: [
              TestLLM.toolCall("call-grandchild", SubagentTool.name, {
                agent: "fallback",
                description: "grandchild review",
                prompt: "review the grandchild fixture",
              }),
              TestLLM.text("child launched grandchild", "child-turn-1"),
              TestLLM.text("child saw first grandchild report", "child-turn-2"),
              TestLLM.text("child saw grandchild finish", "child-turn-3"),
            ],
            fallback: [
              TestLLM.toolCall("call-grandchild-shell", ShellTool.name, { command, background: true }),
              TestLLM.text("grandchild started tests", "grandchild-turn-1"),
              TestLLM.text("grandchild finished", "grandchild-turn-2"),
            ],
            build: [
              TestLLM.text("parent ack", "parent-1"),
              TestLLM.text("parent ack", "parent-2"),
              TestLLM.text("parent ack", "parent-3"),
              TestLLM.text("parent ack", "parent-4"),
            ],
          }),
        )

        const launched = yield* h.call("call-child", { description: "child review" })
        const childID = outputSessionID(launched.metadata)

        yield* waitForReports(h, childID, 1)
        const firstChild = (yield* deliveredReports(h, childID))[0]!
        const grandchildID = Schema.decodeUnknownSync(Session.ID)(firstChild.metadata?.childID)
        expect(firstChild.text).toContain("grandchild started tests")
        expect(firstChild.text).toContain("Background work still running:\n- shell (")

        // The child reports the grandchild's still-running shell to the root, attributed to
        // the grandchild's session rather than skipping a level. MoruDesk: the child waited for the grandchild, so
        // what it said before is no report.
        yield* waitForReports(h, h.parent.id, 1)
        const firstRoot = (yield* deliveredReports(h, h.parent.id))[0]!
        expect(firstRoot.text).toContain("child saw first grandchild report")
        expect(firstRoot.text).toContain("Background work still running:\n- shell (")
        expect(firstRoot.text).toContain(`in ${grandchildID})`)

        yield* Effect.promise(() => Bun.write(release, "go"))
        yield* waitForReports(h, childID, 2)
        yield* waitForReports(h, h.parent.id, 2)
        const childReports = yield* deliveredReports(h, childID)
        const rootReports = yield* deliveredReports(h, h.parent.id)
        expect(childReports[1]!.text).toContain("grandchild finished")
        expect(childReports[1]!.text).not.toContain("Background work still running:")
        expect(childReports.every((report) => report.metadata?.childID === grandchildID)).toBe(true)
        expect(rootReports.some((report) => report.text.includes("child saw grandchild finish"))).toBe(true)
        expect(rootReports.some((report) => report.text.includes("child launched grandchild"))).toBe(false)
        expect(rootReports.every((report) => report.metadata?.childID === childID)).toBe(true)
        // A grandchild's shell is named in the child's background list, but the grandchild
        // never sends its own `<background-result kind="subagent">` report to the root.
        expect(
          rootReports.some((report) =>
            report.text.includes(`<background-result kind="subagent" sessionID="${grandchildID}"`),
          ),
        ).toBe(false)
        expect(yield* h.jobs.pendingBackground).toEqual([])
      }),
    30_000,
  )

  for (const replay of [false, true]) {
    e2e.live(`recovers the parent wake after ${replay ? "replayed" : "live"} report acknowledgement`, () =>
      Effect.gen(function* () {
        const dir = yield* tmpdirScoped()
        const database = path.join(dir.path, "ack.sqlite")
        const crashed = yield* Deferred.make<void>()
        const h = yield* harness({ snapshotOnAck: database, inbox: replay ? crashInbox(crashed) : undefined })
        const launched = yield* h.call("launch")
        const child = outputSessionID(launched.metadata)
        yield* h.execution.awaitIdle(child)
        yield* h.jobs.wait({ id: child })
        if (replay) yield* h.restart.resumeSuspendedSessions
        yield* h.execution.awaitIdle(h.parent.id)

        const next = yield* boot(yield* Effect.scope, { database, global: h.global, llm: h.llmContext })
        yield* prepareLocation(next, h.location)
        const pending = yield* next.sessions.inbox(h.parent.id)
        expect(pending).toMatchObject([{ type: "synthetic", payload: { metadata: { childID: child } } }])
        expect(yield* next.jobs.pendingBackground).toEqual([])
        expect(yield* next.store.listSuspended()).toEqual([])
        const parked = yield* next.sessions.create({ location: h.location })
        yield* next.sessions.synthetic({
          sessionID: parked.id,
          text: "admit only",
          metadata: { source: "subagent" },
          resume: false,
        })
        yield* next.restart.resumeSuspendedSessions
        yield* next.execution.awaitIdle(h.parent.id)
        expect((yield* deliveredReports(next, h.parent.id)).map((notice) => notice.id)).toEqual([pending[0]!.id])
        expect(yield* next.sessions.inbox(h.parent.id)).toEqual([])
        expect(yield* next.sessions.inbox(parked.id)).toHaveLength(1)
      }),
    )
  }

  e2e.live(
    "MoruDesk: the user talks to a finished subagent, and the parent reads it on its next turn",
    () =>
      Effect.gen(function* () {
        const h = yield* harness()
        yield* h.llm.serve(
          script({
            reviewer: [TestLLM.text("survey done", "turn-1"), TestLLM.text("without Busan", "turn-2")],
            build: [TestLLM.text("parent ack", "parent-1"), TestLLM.text("parent uses it", "parent-2")],
          }),
        )
        const parentRequests = h.llm
          .requests()
          .pipe(Effect.map((requests) => requests.filter((request) => request.model.id === "build")))
        const launched = yield* h.call("call-launch")
        const childID = outputSessionID(launched.metadata)
        yield* waitForReports(h, h.parent.id, 1)
        yield* h.sessions.wait(h.parent.id)
        const before = (yield* parentRequests).length

        yield* h.sessions.prompt({ sessionID: childID, text: "Leave Busan out", fromUser: true })
        yield* h.sessions.wait(childID)
        yield* h.sessions.wait(h.parent.id)
        expect(yield* parentRequests).toHaveLength(before)
        expect((yield* h.sessions.inbox(h.parent.id)).map((item) => item.type)).toEqual(["user", "synthetic"])
        expect((yield* h.sessions.get(childID)).agent).toBe(Agent.ID.make("reviewer"))

        yield* h.sessions.prompt({ sessionID: h.parent.id, text: "Go on" })
        yield* h.sessions.wait(h.parent.id)
        const read = JSON.stringify((yield* parentRequests).at(-1)?.messages)
        expect(read.indexOf("Leave Busan out")).toBeGreaterThan(-1)
        expect(read.indexOf("without Busan")).toBeGreaterThan(read.indexOf("Leave Busan out"))
        expect(read.indexOf("Go on")).toBeGreaterThan(read.indexOf("without Busan"))
      }),
    30_000,
  )

  e2e.live(
    "replays the report committed before a crash without running the child again",
    () =>
      Effect.gen(function* () {
        const crashed = yield* Deferred.make<void>()
        const h = yield* harness({ inbox: crashInbox(crashed) })
        yield* h.llm.serve(
          script({
            reviewer: [TestLLM.text("crash-safe answer", "turn-1")],
            build: [TestLLM.text("parent ack", "parent-1")],
          }),
        )

        const launched = yield* h.call("call-launch")
        const childID = outputSessionID(launched.metadata)
        yield* Deferred.await(crashed)
        yield* h.sessions.wait(childID)
        yield* h.jobs.wait({ id: childID })

        // The terminal transaction released the claim and persisted the report,
        // but delivery never happened.
        expect((yield* h.sessions.context(h.parent.id)).filter((message) => message.type === "synthetic")).toEqual([])
        expect(yield* h.jobs.pendingBackground).toMatchObject([
          { id: childID, status: "completed", output: "crash-safe answer", recovery: { outstanding: [] } },
        ])
        expect(yield* claims(h)).toEqual({ [h.parent.id]: false, [childID]: false })
        const requests = yield* h.llm.requests()
        const childRequests = requests.filter((request) => request.model.id === "reviewer").length
        expect(childRequests).toBe(1)

        yield* h.restart.resumeSuspendedSessions
        yield* waitForReports(h, h.parent.id, 1)
        const reports = yield* deliveredReports(h, h.parent.id)
        expect(reports[0]!.text).toContain("crash-safe answer")
        expect(yield* h.jobs.pendingBackground).toEqual([])
        expect((yield* h.llm.requests()).filter((request) => request.model.id === "reviewer")).toHaveLength(
          childRequests,
        )
        expect((yield* h.sessions.context(h.parent.id)).filter((message) => message.type === "synthetic")).toHaveLength(
          1,
        )

        // A second sweep is idempotent.
        yield* h.restart.resumeSuspendedSessions
        expect(yield* deliveredReports(h, h.parent.id)).toHaveLength(1)
      }),
    30_000,
  )

  e2e.live(
    "resumes a background child killed mid-turn and reports exactly once",
    () =>
      Effect.gen(function* () {
        const base = yield* setup()
        const database = path.join(base.dir.path, "restart.sqlite")
        const firstScope = yield* Scope.make()
        yield* Effect.addFinalizer(() => Scope.close(firstScope, Exit.void))
        const first = yield* boot(firstScope, {
          database,
          global: base.global,
          llm: base.llmContext,
        })
        yield* prepareLocation(first, base.location)
        const registry = yield* Tool.Service.pipe(Effect.provide(first.locations.get(base.location)))
        const parent = yield* first.sessions.create({
          location: base.location,
          model: Model.Ref.make({ id: Model.ID.make("parent"), providerID: Provider.ID.make("test") }),
        })
        yield* base.llm.serve(
          script({
            reviewer: [TestLLM.text("interrupted answer", "turn-1"), TestLLM.text("recovered answer", "turn-2")],
            build: [TestLLM.text("parent ack", "parent-1")],
          }),
        )
        const gate = yield* base.llm.gate()
        const launched = yield* executeTool(registry, {
          sessionID: parent.id,
          ...toolIdentity,
          call: {
            type: "tool-call",
            id: "call-launch",
            name: SubagentTool.name,
            input: { agent: "reviewer", description: "restart review", prompt: "review this" },
          },
        })
        const childID = outputSessionID(launched.metadata)
        yield* gate.started
        expect(yield* first.jobs.pendingBackground).toMatchObject([{ id: childID, status: "running" }])
        expect((yield* claims(first))[childID]).toBe(true)

        // Crash the first process mid-turn: the claim and running outbox row survive.
        yield* Scope.close(firstScope, Exit.void)
        yield* gate.release

        const secondScope = yield* Scope.make()
        yield* Effect.addFinalizer(() => Scope.close(secondScope, Exit.void))
        const second = yield* boot(secondScope, {
          database,
          global: base.global,
          llm: base.llmContext,
        })
        yield* prepareLocation(second, base.location)
        expect((yield* claims(second))[childID]).toBe(true)
        expect(yield* second.jobs.pendingBackground).toMatchObject([{ id: childID, status: "running" }])
        expect((yield* second.sessions.get(childID)).parentID).toBe(parent.id)
        yield* second.restart.resumeSuspendedSessions

        yield* waitForReports(second, parent.id, 1)
        const reports = yield* deliveredReports(second, parent.id)
        expect(reports).toHaveLength(1)
        expect(reports[0]!.text).toContain("recovered answer")
        expect(reports[0]!.text).not.toContain("interrupted answer")
        expect(yield* second.jobs.pendingBackground).toEqual([])
        expect((yield* claims(second))[childID]).toBe(false)
        const reviewerRequests = (yield* base.llm.requests()).filter((request) => request.model.id === "reviewer")
        expect(reviewerRequests).toHaveLength(2)

        yield* second.restart.resumeSuspendedSessions
        expect(yield* deliveredReports(second, parent.id)).toHaveLength(1)
      }),
    30_000,
  )

  e2e.live(
    "deleting a parent mid-run settles cleanly without leftover job rows",
    () => {
      const errors: string[] = []
      const logger = Logger.make(({ logLevel, message }) => {
        if (logLevel === "Error") errors.push(String(message))
      })
      return Effect.gen(function* () {
        const h = yield* harness()
        yield* h.llm.serve(
          script({
            reviewer: [TestLLM.text("never delivered", "turn-1")],
            build: [TestLLM.text("parent ack", "parent-1")],
          }),
        )
        const gate = yield* h.llm.gate()
        const launched = yield* h.call("call-launch")
        const childID = outputSessionID(launched.metadata)
        yield* gate.started
        expect((yield* claims(h))[childID]).toBe(true)

        expect(Exit.isSuccess(yield* h.sessions.remove(h.parent.id).pipe(Effect.exit))).toBe(true)
        yield* h.execution.awaitIdle(h.parent.id)
        yield* gate.release
        expect(yield* h.sessions.get(h.parent.id).pipe(Effect.exit)).toMatchObject({ _tag: "Failure" })
        expect(yield* h.sessions.get(childID).pipe(Effect.exit)).toMatchObject({ _tag: "Failure" })
        expect(yield* h.jobs.pendingBackground).toEqual([])
        expect(yield* h.jobs.get(childID)).toBeUndefined()
        expect(yield* h.database.db.select().from(JobTable).all().pipe(Effect.orDie)).toEqual([])
        expect(errors).toEqual([])
      }).pipe(Effect.provide(Logger.layer([logger])))
    },
    30_000,
  )

  e2e.live(
    "deleting a child mid-run settles cleanly and clears its job",
    () => {
      const errors: string[] = []
      const logger = Logger.make(({ logLevel, message }) => {
        if (logLevel === "Error") errors.push(String(message))
      })
      return Effect.gen(function* () {
        const h = yield* harness()
        yield* h.llm.serve(
          script({
            reviewer: [TestLLM.text("never delivered", "turn-1")],
            build: [TestLLM.text("parent ack", "parent-1")],
          }),
        )
        const gate = yield* h.llm.gate()
        const launched = yield* h.call("call-launch")
        const childID = outputSessionID(launched.metadata)
        yield* gate.started

        expect(Exit.isSuccess(yield* h.sessions.remove(childID).pipe(Effect.exit))).toBe(true)
        yield* gate.release
        yield* h.sessions.wait(h.parent.id)
        expect(yield* h.sessions.get(childID).pipe(Effect.exit)).toMatchObject({ _tag: "Failure" })
        expect(yield* h.sessions.get(h.parent.id)).toMatchObject({ id: h.parent.id })
        expect(yield* h.jobs.pendingBackground).toEqual([])
        expect(yield* h.jobs.get(childID)).toBeUndefined()
        expect(yield* h.database.db.select().from(JobTable).all().pipe(Effect.orDie)).toEqual([])
        const reports = yield* deliveredReports(h, h.parent.id)
        expect(reports).toHaveLength(1)
        expect(reports[0]!.metadata).toMatchObject({ source: "subagent", childID, state: "cancelled" })
        expect(errors).toEqual([])
      }).pipe(Effect.provide(Logger.layer([logger])))
    },
    30_000,
  )
})

// MoruDesk
describe("many subagents of one conversation", () => {
  const launch = Effect.fnUntraced(function* (
    h: Effect.Success<ReturnType<typeof harness>>,
    names: ReadonlyArray<string>,
  ) {
    return yield* Effect.forEach(names, (name) =>
      h
        .call(`call-${name}`, { prompt: name, description: name })
        .pipe(Effect.map((result) => ({ result, id: outputSessionID(result.metadata) }))),
    )
  })
  const queued = (h: Effect.Success<ReturnType<typeof harness>>) =>
    h.jobs.backgroundJobs.pipe(
      Effect.map((jobs) => jobs.flatMap((job) => (job.kind === "subagent" && job.queued ? [job.id] : []))),
    )

  e2e.live(
    "three work at once and the rest start in order as they finish",
    () =>
      Effect.gen(function* () {
        const h = yield* harness()
        const names = ["task-a", "task-b", "task-c", "task-d", "task-e"]
        const plan = tasks(Object.fromEntries(names.map((name) => [name, [when(TestLLM.text(`${name} done`, name))]])))
        yield* h.llm.serve(plan.serve)
        const children = yield* launch(h, names)
        expect((yield* plan.settled(3)).toSorted()).toEqual(["task-a", "task-b", "task-c"])
        expect(yield* queued(h)).toEqual([children[3]!.id, children[4]!.id])
        const started = h.jobs.backgroundJobs.pipe(
          Effect.map((jobs) => jobs.find((job) => job.id === children[3]!.id)!.time.started),
        )
        const asked = yield* started
        expect(children.map((child) => JSON.stringify(child.result).includes("starts by itself"))).toEqual([
          false,
          false,
          false,
          true,
          true,
        ])

        yield* plan.release("task-b")
        expect((yield* plan.settled(4)).slice(3)).toEqual(["task-d"])
        expect(yield* queued(h)).toEqual([children[4]!.id])
        // Its time runs from its turn.
        expect(yield* started).toBeGreaterThan(asked)
        yield* plan.release("task-a")
        expect((yield* plan.settled(5)).slice(4)).toEqual(["task-e"])
        yield* Effect.forEach(["task-c", "task-d", "task-e"], plan.release)
        yield* waitForReports(h, h.parent.id, 5)
        expect(yield* h.jobs.pendingBackground).toEqual([])
      }),
    30_000,
  )

  e2e.live(
    "one that asks for permission leaves its place, and talking to a waiting one starts it",
    () =>
      Effect.gen(function* () {
        const h = yield* harness({ config: { experimental: { subagent_concurrency: 1 } } })
        const names = ["task-a", "task-b", "task-c"]
        const plan = tasks(Object.fromEntries(names.map((name) => [name, [when(TestLLM.text(`${name} done`, name))]])))
        yield* h.llm.serve(plan.serve)
        const children = yield* launch(h, names)
        expect(yield* plan.settled(1)).toEqual(["task-a"])
        yield* h.sessions.prompt({ sessionID: children[2]!.id, text: "Start now", fromUser: true })
        expect(yield* plan.settled(2)).toEqual(["task-a", "task-c"])
        expect(yield* queued(h)).toEqual([children[1]!.id])

        yield* plan.release("task-c")
        yield* waitForReports(h, h.parent.id, 1)
        expect(yield* plan.settled(2)).toEqual(["task-a", "task-c"])
        yield* Context.get(h.context, Bus.Service).publish(Permission.Event.Asked, {
          id: Permission.ID.create(),
          sessionID: children[0]!.id,
          action: "shell",
          resources: ["ls"],
        })
        expect(yield* plan.settled(3)).toEqual(["task-a", "task-c", "task-b"])
        yield* Effect.forEach(["task-a", "task-b"], plan.release)
        yield* waitForReports(h, h.parent.id, 3)
        expect(yield* h.jobs.pendingBackground).toEqual([])
      }),
    30_000,
  )

  e2e.live(
    "one whose request is answered at once keeps its place",
    () =>
      Effect.gen(function* () {
        const h = yield* harness({ config: { experimental: { subagent_concurrency: 1 } } })
        const names = ["task-a", "task-b"]
        const plan = tasks(Object.fromEntries(names.map((name) => [name, [when(TestLLM.text(`${name} done`, name))]])))
        yield* h.llm.serve(plan.serve)
        const children = yield* launch(h, names)
        expect(yield* plan.settled(1)).toEqual(["task-a"])
        const bus = Context.get(h.context, Bus.Service)
        const requestID = Permission.ID.create()
        yield* bus.publish(Permission.Event.Asked, {
          id: requestID,
          sessionID: children[0]!.id,
          action: "shell",
          resources: ["ls"],
        })
        yield* bus.publish(Permission.Event.Replied, { sessionID: children[0]!.id, requestID, reply: "once" })
        // Past the wait after which an unanswered request gives up the place.
        yield* Effect.sleep("4 seconds")
        expect(yield* queued(h)).toEqual([children[1]!.id])
        expect(yield* plan.settled(1)).toEqual(["task-a"])

        yield* plan.release("task-a")
        expect(yield* plan.settled(2)).toEqual(["task-a", "task-b"])
        yield* plan.release("task-b")
        yield* waitForReports(h, h.parent.id, 2)
      }),
    30_000,
  )

  e2e.live(
    "refuses more than twenty",
    () =>
      Effect.gen(function* () {
        const h = yield* harness({ config: { experimental: { subagent_concurrency: 1 } } })
        const names = Array.from({ length: 20 }, (_, index) => `task-n${index}`)
        const plan = tasks(Object.fromEntries(names.map((name) => [name, [when(TestLLM.text(`${name} done`, name))]])))
        yield* h.llm.serve(plan.serve)
        yield* launch(h, names)
        expect(yield* h.call("call-more")).toMatchObject({
          status: "error",
          error: { message: expect.stringContaining("already work or wait") },
        })
      }),
    30_000,
  )

  e2e.live(
    "three that each wait for one of their own all finish, and report once with the whole answer",
    () =>
      Effect.gen(function* () {
        const h = yield* harness()
        const names = ["task-a", "task-b", "task-c"]
        const plan = tasks(
          Object.fromEntries(
            names.flatMap((name) => [
              [
                name,
                [
                  nested(`call-below-${name}`, `task-below_${name.slice(-1)}`),
                  TestLLM.text(`${name} waits`, `${name}-1`),
                  TestLLM.text(`${name} whole answer`, `${name}-2`),
                ],
              ],
              [`task-below_${name.slice(-1)}`, [when(TestLLM.text("part", `below-${name}`))]],
            ]),
          ),
        )
        yield* h.llm.serve(plan.serve)
        const children = yield* launch(h, names)
        yield* plan.settled(9)
        expect(yield* deliveredReports(h, h.parent.id)).toEqual([])
        expect((yield* h.jobs.backgroundJobs).filter((job) => job.status === "running")).toHaveLength(6)
        yield* Effect.forEach(names, (name) => plan.release(`task-below_${name.slice(-1)}`))
        yield* waitForReports(h, h.parent.id, 3)
        const reports = yield* deliveredReports(h, h.parent.id)
        expect(reports).toHaveLength(3)
        expect(reports.every((report) => report.text.includes("whole answer"))).toBe(true)
        expect(new Set(reports.map((report) => report.metadata?.childID))).toEqual(
          new Set(children.map((child) => child.id)),
        )
        expect(yield* h.jobs.pendingBackground).toEqual([])
      }),
    30_000,
  )

  e2e.live(
    "a subagent is woken once for several of its own",
    () =>
      Effect.gen(function* () {
        const h = yield* harness()
        const plan = tasks({
          "task-a": [
            nested("call-x", "task-x"),
            nested("call-y", "task-y"),
            TestLLM.text("waits", "a-1"),
            TestLLM.text("whole answer", "a-2"),
          ],
          "task-x": [when(TestLLM.text("x done", "x"))],
          "task-y": [when(TestLLM.text("y done", "y"))],
        })
        yield* h.llm.serve(plan.serve)
        const [child] = yield* launch(h, ["task-a"])
        yield* plan.settled(5)
        yield* plan.release("task-x")
        expect(yield* plan.settled(5)).toHaveLength(5)
        yield* plan.release("task-y")
        yield* waitForReports(h, h.parent.id, 1)
        expect(yield* plan.settled(6)).toHaveLength(6)
        expect(yield* deliveredReports(h, child!.id)).toHaveLength(2)
        expect((yield* deliveredReports(h, h.parent.id)).map((report) => report.text)).toEqual([
          expect.stringContaining("whole answer"),
        ])
      }),
    30_000,
  )

  e2e.live(
    "stopping one stops what it started, and its parent hears of it once",
    () =>
      Effect.gen(function* () {
        const h = yield* harness({ config: { experimental: { subagent_concurrency: 2 } } })
        const plan = tasks({
          "task-a": [nested("call-x", "task-x"), nested("call-y", "task-y"), TestLLM.text("waits", "a-1")],
          "task-x": [when(TestLLM.text("x done", "x"))],
          "task-y": [when(TestLLM.text("y done", "y"))],
          "task-z": [when(TestLLM.text("z done", "z"))],
        })
        yield* h.llm.serve(plan.serve)
        const [child] = yield* launch(h, ["task-a"])
        yield* plan.settled(5)
        const [waiting] = yield* launch(h, ["task-z"])
        expect(yield* queued(h)).toEqual([waiting!.id])

        // One that waits for its turn has no execution to stop.
        yield* h.sessions.interrupt(waiting!.id, { byUser: true })
        yield* waitForReports(h, h.parent.id, 1)
        yield* h.sessions.interrupt(child!.id, { byUser: true })
        yield* waitForReports(h, h.parent.id, 2)
        yield* Effect.forEach(["task-x", "task-y", "task-z"], plan.release)
        expect(yield* plan.settled(5)).toHaveLength(5)
        expect((yield* deliveredReports(h, h.parent.id)).map((report) => report.metadata)).toMatchObject([
          { childID: waiting!.id, state: "cancelled" },
          { childID: child!.id, state: "cancelled" },
        ])
        expect(
          (yield* deliveredReports(h, h.parent.id)).every((report) => !report.text.includes("still running")),
        ).toBe(true)
        expect(yield* deliveredReports(h, child!.id)).toEqual([])
        expect(yield* h.sessions.active).toEqual(new Set())
        expect(yield* h.jobs.pendingBackground).toEqual([])
      }),
    30_000,
  )

  e2e.live(
    "one that is stopped stays stopped, with a report of its own still to read",
    () =>
      Effect.gen(function* () {
        const h = yield* harness()
        const plan = tasks({
          "task-a": [
            nested("call-x", "task-x"),
            nested("call-y", "task-y"),
            when(TestLLM.text("a goes on", "a-1")),
            TestLLM.text("a woke again", "a-2"),
          ],
          "task-x": [when(TestLLM.text("x done", "x"))],
          "task-y": [when(TestLLM.text("y done", "y"))],
        })
        yield* h.llm.serve(plan.serve)
        const [child] = yield* launch(h, ["task-a"])
        yield* plan.settled(5)
        yield* plan.release("task-x")
        yield* h.sessions
          .inbox(child!.id)
          .pipe(Effect.repeat({ until: (items) => items.length > 0, times: 200, schedule: Schedule.spaced(20) }))

        // As the composer's Stop button does.
        yield* h.sessions.interrupt(child!.id, { byUser: true, resume: true })
        yield* waitForReports(h, h.parent.id, 1)
        yield* Effect.forEach(["task-a", "task-y"], plan.release)
        expect(yield* plan.settled(5)).toHaveLength(5)
        expect((yield* deliveredReports(h, h.parent.id)).map((report) => report.metadata)).toMatchObject([
          { childID: child!.id, state: "cancelled" },
        ])
        expect(yield* h.sessions.active).toEqual(new Set())
        expect(yield* h.jobs.pendingBackground).toEqual([])
      }),
    30_000,
  )

  e2e.live(
    "a stop on the main conversation holds after the user talked to a subagent, and a message to it goes on",
    () =>
      Effect.gen(function* () {
        const h = yield* harness()
        const plan = tasks({ "task-a": [TestLLM.text("first answer", "a-1"), TestLLM.text("second answer", "a-2")] })
        const release = yield* Deferred.make<void>()
        let hold = false
        yield* h.llm.serve((request) =>
          hold && request.model.id === "build" ? when(TestLLM.text("long work", "long"))(release) : plan.serve(request),
        )
        const [child] = yield* launch(h, ["task-a"])
        yield* waitForReports(h, h.parent.id, 1)
        const parentRequests = h.llm
          .requests()
          .pipe(Effect.map((requests) => requests.filter((request) => request.model.id === "build").length))
        const working = Effect.fnUntraced(function* (count: number) {
          yield* parentRequests.pipe(
            Effect.repeat({ until: (length) => length >= count, times: 200, schedule: Schedule.spaced(20) }),
          )
          yield* Effect.sleep(150)
          expect(yield* parentRequests).toBe(count)
        })
        const before = yield* parentRequests
        hold = true
        yield* h.sessions.prompt({ sessionID: h.parent.id, text: "Do the long work" })
        yield* working(before + 1)
        yield* h.sessions.prompt({ sessionID: child!.id, text: "Leave Busan out", fromUser: true })
        yield* plan.settled(2)
        const unread = Effect.map(h.sessions.inbox(h.parent.id), (items) => items.map((item) => item.type))
        expect(yield* unread).toEqual(["user", "synthetic"])

        yield* h.sessions.interrupt(h.parent.id, { byUser: true, resume: true })
        yield* h.sessions.wait(h.parent.id)
        yield* working(before + 1)
        expect(yield* unread).toEqual(["user", "synthetic"])
        expect(yield* h.sessions.active).toEqual(new Set())

        // A message sent to the main conversation before the stop still starts it.
        yield* h.sessions.prompt({ sessionID: h.parent.id, text: "Work on" })
        yield* working(before + 2)
        yield* h.sessions.prompt({ sessionID: h.parent.id, text: "Do this instead", delivery: "steer" })
        yield* h.sessions.interrupt(h.parent.id, { byUser: true, resume: true })
        yield* working(before + 3)
        yield* Deferred.succeed(release, undefined)
        yield* h.sessions.wait(h.parent.id)
      }),
    30_000,
  )

  e2e.live(
    "one whose request the user declines stops what it started, and its parent hears of it once",
    () =>
      Effect.gen(function* () {
        const h = yield* harness()
        yield* Agent.Service.use((agents) =>
          agents.transform((editor) =>
            editor.update(Agent.ID.make("reviewer"), (agent) => {
              agent.permissions.push({ action: "shell", resource: "*", effect: "ask" })
            }),
          ),
        ).pipe(Effect.provide(h.locations.get(h.location)))
        const plan = tasks({
          "task-a": [
            nested("call-x", "task-x"),
            TestLLM.toolCall("call-shell", ShellTool.name, { command: "echo hi" }),
            TestLLM.text("a woke again", "a-2"),
          ],
          "task-x": [nested("call-w", "task-w"), TestLLM.text("waits", "x-1"), TestLLM.text("x done", "x-2")],
          "task-w": [when(TestLLM.text("w done", "w"))],
        })
        yield* h.llm.serve(plan.serve)
        const [child] = yield* launch(h, ["task-a"])
        yield* plan.settled(5)
        yield* Permission.Service.use((permission) =>
          Effect.gen(function* () {
            const [request] = yield* permission
              .forSession(child!.id)
              .pipe(Effect.repeat({ until: (items) => items.length > 0, times: 200, schedule: Schedule.spaced(20) }))
            yield* permission.reply({ requestID: request!.id, reply: "reject" })
          }),
        ).pipe(Effect.provide(h.locations.get(h.location)))
        yield* waitForReports(h, h.parent.id, 1)
        yield* plan.release("task-w")
        expect(yield* plan.settled(5)).toHaveLength(5)
        const reports = yield* deliveredReports(h, h.parent.id)
        expect(reports.map((report) => report.metadata)).toMatchObject([{ childID: child!.id, state: "cancelled" }])
        expect(reports[0]!.text).toContain("the user declined what it asked to do")
        expect(reports[0]!.text).not.toContain("still running")
        expect(yield* deliveredReports(h, child!.id)).toEqual([])
        expect(yield* h.sessions.inbox(child!.id)).toEqual([])
        expect(yield* h.sessions.active).toEqual(new Set())
        expect(yield* h.jobs.pendingBackground).toEqual([])
      }),
    30_000,
  )

  e2e.live(
    "one that waits for its own ends as interrupted when one above it is stopped",
    () =>
      Effect.gen(function* () {
        const h = yield* harness()
        const plan = tasks({
          "task-a": [nested("call-x", "task-x"), TestLLM.text("waits", "a-1")],
          "task-x": [nested("call-w", "task-w"), TestLLM.text("waits", "x-1")],
          "task-w": [when(TestLLM.text("w done", "w"))],
        })
        yield* h.llm.serve(plan.serve)
        const [child] = yield* launch(h, ["task-a"])
        yield* plan.settled(5)
        const [below] = (yield* h.sessions.list({ parentID: child!.id })).data
        expect(below!.outcome).toBe("succeeded")

        yield* h.sessions.interrupt(child!.id, { byUser: true })
        yield* waitForReports(h, h.parent.id, 1)
        expect((yield* h.sessions.get(below!.id)).outcome).toBe("interrupted")
        expect(yield* deliveredReports(h, child!.id)).toEqual([])
        expect(yield* deliveredReports(h, h.parent.id)).toHaveLength(1)
        expect(yield* h.jobs.pendingBackground).toEqual([])
      }),
    30_000,
  )

  e2e.live(
    "what the user asked a subagent for does not wake the main conversation, whatever it starts",
    () =>
      Effect.gen(function* () {
        const h = yield* harness()
        const plan = tasks({
          "task-a": [
            TestLLM.text("first answer", "a-1"),
            nested("call-x", "task-x"),
            TestLLM.toolCall("call-shell", ShellTool.name, {
              command: "sleep 0.3; echo tests passed",
              background: true,
            }),
            TestLLM.text("started both", "a-2"),
            TestLLM.text("one of two", "a-3"),
            TestLLM.text("all done", "a-4"),
          ],
          "task-x": [TestLLM.text("x done", "x")],
        })
        yield* h.llm.serve(plan.serve)
        const [child] = yield* launch(h, ["task-a"])
        yield* waitForReports(h, h.parent.id, 1)
        const parentRequests = h.llm
          .requests()
          .pipe(Effect.map((requests) => requests.filter((request) => request.model.id === "build").length))
        const before = yield* parentRequests

        yield* h.sessions.prompt({ sessionID: child!.id, text: "Run the tests too", fromUser: true })
        yield* plan.settled(7)
        yield* Effect.sleep(500)
        expect(yield* h.sessions.active).toEqual(new Set())
        expect(yield* parentRequests).toBe(before)
        expect((yield* h.sessions.inbox(h.parent.id)).map((item) => item.type)).toEqual(["user", "synthetic"])
        expect(yield* h.jobs.pendingBackground).toEqual([])
      }),
    30_000,
  )

  e2e.live(
    "what the user tells the lowest one reaches every session above it",
    () =>
      Effect.gen(function* () {
        const h = yield* harness()
        const plan = tasks({
          "task-a": [nested("call-x", "task-x"), TestLLM.text("waits", "a-1")],
          "task-x": [when(TestLLM.text("x done", "x"))],
        })
        yield* h.llm.serve(plan.serve)
        const [child] = yield* launch(h, ["task-a"])
        yield* plan.settled(3)
        const grandchild = (yield* h.sessions.list({ parentID: child!.id })).data[0]!
        const prompt = yield* h.sessions.prompt({ sessionID: grandchild.id, text: "Leave Busan out", fromUser: true })
        const copies = Effect.forEach([child!.id, h.parent.id], (id) =>
          h.sessions
            .inbox(id)
            .pipe(Effect.map((inbox) => inbox.flatMap((item) => (item.type === "user" ? [item.payload.text] : [])))),
        )
        const [near, far] = yield* copies
        expect(near).toEqual([expect.stringContaining("Leave Busan out")])
        expect(far).toEqual([expect.stringContaining("task-a › task-x")])
        yield* h.sessions.cancelInbox({ sessionID: grandchild.id, inboxID: prompt.id })
        expect(yield* copies).toEqual([[], []])
      }),
    30_000,
  )

  e2e.live(
    "only an agent whose rules name it may start its own, down to three layers",
    () =>
      Effect.gen(function* () {
        const h = yield* harness()
        const plan = tasks({
          "task-a": [nested("call-x", "task-x"), TestLLM.text("waits", "a-1"), TestLLM.text("done", "a-2")],
          "task-x": [nested("call-y", "task-y"), TestLLM.text("waits", "x-1"), TestLLM.text("done", "x-2")],
          "task-y": [TestLLM.text("done", "y-1")],
          "task-w": [TestLLM.text("done", "w-1")],
        })
        yield* h.llm.serve(plan.serve)
        yield* launch(h, ["task-a"])
        yield* h.call("call-w", { agent: "wide", prompt: "task-w", description: "task-w" })
        yield* waitForReports(h, h.parent.id, 2)
        const offered = (yield* h.llm.requests()).flatMap((request) => {
          if (request.model.id === "build") return []
          const name = JSON.stringify(request.messages).match(/task-\w+/)?.[0]
          return [[name, request.tools.some((tool) => tool.name === SubagentTool.name)] as const]
        })
        expect(Object.fromEntries(offered)).toEqual({
          "task-a": true,
          "task-x": true,
          "task-y": false,
          "task-w": false,
        })
      }),
    30_000,
  )

  e2e.live(
    "a restart goes on with the ones that worked, and keeps the others waiting in order",
    () =>
      Effect.gen(function* () {
        const dir = yield* tmpdirScoped()
        const scope = yield* Scope.make()
        const base = yield* setup({
          config: { experimental: { subagent_concurrency: 2 } },
          database: path.join(dir.path, "queue.sqlite"),
        })
        const start = Effect.fnUntraced(function* (scope: Scope.Scope) {
          const app = yield* boot(scope, { database: base.database, global: base.global, llm: base.llmContext })
          yield* prepareLocation(app, base.location)
          return app
        })
        const first = yield* start(scope)
        const registry = yield* Tool.Service.pipe(Effect.provide(first.locations.get(base.location)))
        const parent = yield* first.sessions.create({ location: base.location })
        const before = tasks({
          "task-a": [nested("call-x", "task-x"), TestLLM.text("waits", "a-1")],
          "task-x": [when(TestLLM.text("never", "x"))],
          "task-b": [when(TestLLM.text("never", "b"))],
          "task-c": [when(TestLLM.text("never", "c"))],
          "task-d": [when(TestLLM.text("never", "d"))],
        })
        yield* base.llm.serve(before.serve)
        const run = (name: string) =>
          executeTool(registry, {
            sessionID: parent.id,
            ...toolIdentity,
            call: {
              type: "tool-call",
              id: `call-${name}`,
              name: SubagentTool.name,
              input: { agent: "reviewer", description: name, prompt: name },
            },
          }).pipe(Effect.map((result) => outputSessionID(result.metadata)))
        yield* run("task-a")
        yield* before.settled(3)
        const worked = yield* run("task-b")
        const waited = [yield* run("task-c"), yield* run("task-d")]
        expect((yield* before.settled(4)).toSorted()).toEqual(["task-a", "task-a", "task-b", "task-x"])
        yield* Scope.close(scope, Exit.void)

        const second = yield* Scope.make()
        yield* Effect.addFinalizer(() => Scope.close(second, Exit.void))
        const app = yield* start(second)
        const after = tasks({
          "task-a": [TestLLM.text("whole answer", "a-2")],
          "task-x": [when(TestLLM.text("x done", "x"))],
          "task-b": [when(TestLLM.text("b done", "b"))],
          "task-c": [when(TestLLM.text("c done", "c"))],
          "task-d": [when(TestLLM.text("d done", "d"))],
        })
        yield* base.llm.serve(after.serve)
        yield* app.restart.resumeSuspendedSessions
        expect((yield* after.settled(2)).toSorted()).toEqual(["task-b", "task-x"])
        yield* after.release("task-b")
        expect((yield* after.settled(3)).slice(2)).toEqual(["task-c"])
        yield* after.release("task-c")
        expect((yield* after.settled(4)).slice(3)).toEqual(["task-d"])
        yield* Effect.forEach(["task-d", "task-x"], after.release)
        yield* waitForReports(app, parent.id, 4)
        const reports = yield* deliveredReports(app, parent.id)
        expect(reports.filter((report) => report.text.includes("whole answer"))).toHaveLength(1)
        const notices = (sessionID: Session.ID) =>
          app.sessions
            .context(sessionID)
            .pipe(
              Effect.map(
                (messages) =>
                  messages.filter((message) => message.type === "synthetic" && message.metadata?.notice === "restart")
                    .length,
              ),
            )
        expect(yield* notices(worked)).toBe(1)
        expect(yield* Effect.forEach(waited, notices)).toEqual([0, 0])
        expect(yield* app.jobs.pendingBackground).toEqual([])
      }),
    40_000,
  )
})
