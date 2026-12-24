export * as ConfigInstructionPlugin from "./instruction.js"

import { define } from "@opencode/plugin/effect/plugin"
import { FSUtil } from "@opencode/util/fs-util"
import { Global } from "@opencode/util/global"
import { containsDirectory } from "@opencode/util/path"
import { TextEncoding } from "@opencode/util/text-encoding"
import path from "path"
import { Effect, FiberMap, PlatformError, PubSub, Result, Semaphore, Stream } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { Config } from "../../config.js"
import { Environment } from "../../environment/index.js"
import { Watcher } from "../../filesystem/watcher.js"
import { InstructionDiscovery } from "../../instruction-discovery.js"
import { Instructions } from "../../instructions/index.js"
import { MoruDeskInstructions } from "../../instructions/morudesk.js"
import { Location } from "../../location.js"
import { Memory } from "../../memory.js"
import { SessionInstructions } from "../../session/instructions.js"

type Loaded =
  | { readonly type: "available"; readonly files: InstructionDiscovery.File[] }
  | { readonly type: "unavailable" }

export const Plugin = define({
  id: "opencode.config.instruction",
  effect: Effect.fn(function* (ctx) {
    const discovery = yield* InstructionDiscovery.Service
    // Activate even when both discovery scopes are disabled: configured `instructions`
    // entries are explicit requests, not discovery.
    yield* Effect.gen(function* () {
      const config = yield* Config.Service
      const environment = yield* Environment.Service
      const fs = yield* FSUtil.Service
      const global = yield* Global.Service
      const http = HttpClient.filterStatusOk(yield* HttpClient.HttpClient)
      const location = yield* Location.Service
      const watcher = yield* Watcher.Service
      const changes = yield* PubSub.sliding<string>(1)
      const watches = yield* FiberMap.make<string>()
      const lock = Semaphore.makeUnsafe(1)
      const rules = environment.path
      const start = environment.local ? yield* fs.resolve(location.directory) : location.directory
      const root = environment.local ? yield* fs.resolve(location.project.directory) : location.project.directory
      const home = environment.available ? yield* fs.resolve(global.home) : undefined
      // Non-local locations (remote workspaces, bare workerd) skip the eager project walk and host
      // watchers here; SessionCwdInstructions loads remote workspace instructions lazily per step.
      const project = environment.local && discovery.project && containsDirectory(root, start)
      const stop = home !== undefined && containsDirectory(home, start) ? home : root
      const names = InstructionDiscovery.filenames(discovery)
      // ~/.claude/CLAUDE.md stands in for the global AGENTS.md when it is missing.
      const globalFiles =
        home !== undefined
          ? [
              yield* fs.resolve(path.join(global.config, "AGENTS.md")),
              ...(discovery.claude ? [yield* fs.resolve(path.join(home, ".claude", "CLAUDE.md"))] : []),
            ]
          : []
      // MoruDesk: its own instructions and the user's memories sit beside the global AGENTS.md.
      const own =
        home !== undefined
          ? {
              base: yield* fs.resolve(path.join(global.config, MoruDeskInstructions.BASE_FILE)),
              memory: yield* fs.resolve(Memory.file(global.config, null)),
              // Worktrees of one repository share its memories.
              folder: environment.local
                ? yield* fs.resolve(Memory.file(global.config, location.project.canonical))
                : undefined,
            }
          : undefined
      const loaded: { current: Loaded } = { current: { type: "available", files: [] } }
      const configured: { sources: string[]; remote: Map<string, InstructionDiscovery.File>; memory: boolean } = {
        memory: true,
        sources: [],
        remote: new Map(),
      }

      const publish = (update: Watcher.Update) => PubSub.publish(changes, update.path).pipe(Effect.asVoid)
      // The ancestor walk can reach the global file when the location sits
      // beneath the global config dir; global: false excludes it there too.
      const candidates = environment.local
        ? [
            ...(discovery.global ? globalFiles : []),
            ...(discovery.global && own ? [own.base, own.memory, ...(own.folder ? [own.folder] : [])] : []),
            ...(project
              ? SessionInstructions.ancestors(start, stop, rules)
                  .flatMap((directory) => names.map((name) => rules.join(directory, name)))
                  .filter((file) => discovery.global || !globalFiles.includes(file))
              : []),
          ]
        : []
      // Watching a file in a folder that is not there ends at once, and the folder's first memory would go unseen.
      if (discovery.global && own?.folder) yield* fs.ensureDir(path.dirname(own.folder)).pipe(Effect.ignore)
      for (const file of new Set(candidates)) {
        const updates = yield* watcher.subscribe({ path: file, type: "file" })
        yield* updates.pipe(Stream.runForEach(publish), Effect.forkScoped({ startImmediately: true }))
      }

      // Host-local global and configured files live on this server, never inside a remote workspace sandbox.
      const readHost = (filepath: string) =>
        environment.local ? SessionInstructions.readFile(environment, filepath) : readHostFile(fs, filepath)

      const globalSource = Effect.fn("ConfigInstructionPlugin.globalSource")(function* () {
        if (!discovery.global || !own) return []
        const read = yield* Effect.all(
          {
            base: readHost(own.base),
            user: Effect.forEach(globalFiles, readHost, { concurrency: "unbounded" }),
            memory: configured.memory ? readHost(own.memory) : Effect.undefined,
            folder: configured.memory && own.folder ? readHost(own.folder) : Effect.undefined,
          },
          { concurrency: "unbounded" },
        )
        // ~/.claude/CLAUDE.md stands in only where MoruDesk's own instructions are missing too: they used to be the
        // global AGENTS.md, which kept it out.
        const user = read.base === undefined ? read.user.find((outcome) => outcome !== undefined) : read.user[0]
        const files: InstructionDiscovery.File[] = []

        for (const outcome of [read.base, user]) {
          if (outcome === undefined) continue
          if (!(outcome instanceof InstructionDiscovery.File)) return outcome
          files.push(outcome)
        }

        if (read.memory !== undefined && !(read.memory instanceof InstructionDiscovery.File)) return read.memory
        if (read.folder !== undefined && !(read.folder instanceof InstructionDiscovery.File)) return read.folder
        const memories = [
          MoruDeskInstructions.memory(own.memory, read.memory?.content, "all"),
          own.folder ? MoruDeskInstructions.memory(own.folder, read.folder?.content, "folder") : undefined,
        ].filter((file) => file !== undefined)
        if (memories.length > 0) files.push(...memories)
        // Only MoruDesk's instructions speak of memory, so only next to them does its absence need saying.
        else if (read.base !== undefined)
          files.push(configured.memory ? MoruDeskInstructions.none(own.memory) : MoruDeskInstructions.off(own.memory))
        return files
      })

      const projectSource = Effect.fn("ConfigInstructionPlugin.projectSource")(function* () {
        if (!project) return []
        const discovered = yield* SessionInstructions.discoverUp({
          environment,
          start,
          stop,
          names,
          exclude: discovery.global ? undefined : new Set(globalFiles),
        })
        return discovered.unavailable ? Instructions.unavailable : discovered.files
      })

      // Relative patterns search upward from the location to the project root. Without
      // project discovery they resolve against the global config directory instead.
      const match = Effect.fn("ConfigInstructionPlugin.match")(function* (source: string) {
        const expanded = source.startsWith("~/") ? path.join(global.home, source.slice(2)) : source
        const options = { absolute: true, include: "file", dot: true } as const
        if (path.isAbsolute(expanded)) {
          // Keep literal directories working as before. When no literal parent exists, treat
          // the whole source as a glob (`~/notes/**/*.md`) with `/` separators.
          const directory = path.dirname(expanded)
          const hasLiteralParent = yield* fs.isDir(directory)
          return yield* fs
            .scan(hasLiteralParent ? path.basename(expanded) : expanded.replaceAll(path.sep, "/"), {
              ...options,
              ...(hasLiteralParent ? { cwd: directory } : {}),
            })
            .pipe(Effect.orElseSucceed(() => [] as string[]))
        }
        if (project) return yield* fs.globUp(expanded, start, root)
        if (!discovery.global) return []
        return yield* fs
          .scan(expanded, { ...options, cwd: global.config })
          .pipe(Effect.orElseSucceed(() => [] as string[]))
      })

      const configuredSource = Effect.fn("ConfigInstructionPlugin.configuredSource")(function* () {
        const files: InstructionDiscovery.File[] = []
        const watched = new Set<string>()
        let unavailable = false
        for (const source of configured.sources) {
          if (isUrl(source)) {
            const file = configured.remote.get(source)
            if (file) files.push(file)
            continue
          }
          if (!environment.available) continue
          for (const item of (yield* match(source)).toSorted()) {
            const resolved = yield* fs.resolve(item)
            if (watched.has(resolved)) continue
            watched.add(resolved)
            const found = yield* readHost(resolved)
            if (found === Instructions.unavailable) {
              unavailable = true
              continue
            }
            if (found instanceof InstructionDiscovery.File) files.push(found)
          }
        }
        if (!environment.local) return unavailable ? Instructions.unavailable : files
        for (const entry of Array.from(watches)) if (!watched.has(entry[0])) yield* FiberMap.remove(watches, entry[0])
        for (const file of watched) {
          const updates = yield* watcher.subscribe({ path: file, type: "file" })
          yield* FiberMap.run(watches, file, updates.pipe(Stream.runForEach(publish)), {
            onlyIfMissing: true,
            startImmediately: true,
          })
        }
        return unavailable ? Instructions.unavailable : files
      })

      // Remote instructions are fetched only when config loads, not on every file rescan.
      // A failed fetch keeps the last good copy or skips the URL, so an unreachable URL
      // never makes the whole instruction set unavailable.
      const reconfigure = Effect.fn("ConfigInstructionPlugin.reconfigure")(
        function* () {
          const entries = yield* config.entries()
          const sources = Array.from(
            new Set(entries.flatMap((entry) => (entry.type === "document" ? (entry.info.instructions ?? []) : []))),
          )
          const fetched = yield* Effect.forEach(
            sources.filter(isUrl),
            (url) =>
              HttpClientRequest.get(url).pipe(
                http.execute,
                Effect.flatMap((response) => response.text),
                Effect.timeout("5 seconds"),
                Effect.map((content) => new InstructionDiscovery.File({ path: url, content })),
                Effect.catchCause((cause) =>
                  Effect.logWarning("failed to fetch instruction url", { url, cause }).pipe(
                    Effect.as(configured.remote.get(url)),
                  ),
                ),
              ),
            { concurrency: 4 },
          )
          configured.sources = sources
          configured.memory = Memory.enabled(entries)
          configured.remote = new Map(
            fetched.filter((file) => file !== undefined).map((file) => [file.path, file] as const),
          )
        },
        (effect) => lock.withPermit(effect),
      )

      const isolate = <A, E, R>(source: string, effect: Effect.Effect<A, E, R>) =>
        effect.pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("failed to load instruction source", { source, cause }).pipe(
              Effect.as(Instructions.unavailable),
            ),
          ),
        )

      const refresh = Effect.fn("ConfigInstructionPlugin.refresh")(
        function* (file?: string) {
          const sources = yield* Effect.all({
            global: isolate("global", globalSource()),
            project: isolate("project", projectSource()),
            configured: isolate("configured", configuredSource()),
          })
          loaded.current =
            Array.isArray(sources.global) && Array.isArray(sources.project) && Array.isArray(sources.configured)
              ? { type: "available", files: [...sources.global, ...sources.project, ...sources.configured] }
              : { type: "unavailable" }
          if (!file) return
          yield* Effect.logDebug("instructions rescanned", {
            file,
            instructions:
              loaded.current.type === "available" ? loaded.current.files.map((item) => item.path) : "unavailable",
          })
        },
        (effect, ..._args: [file?: string]) => lock.withPermit(effect),
      )

      // Editor saves arrive as bursts of watcher events; settle before rescanning once. Subscribe
      // before debouncing so no update slips through while the debounce starts its pull.
      const updates = yield* PubSub.subscribe(changes)
      yield* Stream.fromSubscription(updates).pipe(
        Stream.debounce("100 millis"),
        Stream.runForEach((file) => refresh(file).pipe(Effect.andThen(discovery.reload()))),
        Effect.forkScoped({ startImmediately: true }),
      )
      // Subscribe before the first config read so an update in between still triggers a reload.
      yield* ctx.event.subscribe({ types: ["config.updated"] }).pipe(
        Stream.runForEach(() => reconfigure().pipe(Effect.andThen(refresh()), Effect.andThen(discovery.reload()))),
        Effect.forkScoped({ startImmediately: true }),
      )
      yield* reconfigure()
      yield* refresh()
      yield* discovery.transform((editor) => {
        if (loaded.current.type === "unavailable") {
          editor.unavailable()
          return
        }
        for (const file of loaded.current.files) editor.add(file)
      })
    }).pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("failed to activate instruction source", { cause }).pipe(
          Effect.andThen(discovery.transform((editor) => editor.unavailable())),
          Effect.asVoid,
        ),
      ),
    )
  }),
})

const readHostFile = Effect.fn("ConfigInstructionPlugin.readHostFile")(function* (
  fs: FSUtil.Interface,
  filepath: string,
) {
  const info = yield* Effect.result(fs.stat(filepath))
  if (Result.isFailure(info)) return isMissingOrDenied(info.failure) ? undefined : Instructions.unavailable
  if (info.success.type !== "File" || info.success.size > BigInt(SessionInstructions.MAX_BYTES)) return undefined
  const bytes = yield* Effect.result(
    Stream.mkUint8Array(fs.stream(filepath, { bytesToRead: SessionInstructions.MAX_BYTES + 1 })),
  )
  if (Result.isFailure(bytes)) return isMissingOrDenied(bytes.failure) ? undefined : Instructions.unavailable
  if (bytes.success.byteLength > SessionInstructions.MAX_BYTES) return undefined
  return new InstructionDiscovery.File({ path: filepath, content: TextEncoding.decode(bytes.success).text })
})

function isMissingOrDenied(error: PlatformError.PlatformError) {
  if (error.reason._tag === "NotFound" || FSUtil.isAccessDenied(error)) return true
  const cause = error.reason.cause
  return (
    cause !== null &&
    typeof cause === "object" &&
    "code" in cause &&
    (cause.code === "ENOTDIR" || cause.code === "EISDIR")
  )
}

function isUrl(source: string) {
  return URL.canParse(source) && /^https?:$/.test(new URL(source).protocol)
}
