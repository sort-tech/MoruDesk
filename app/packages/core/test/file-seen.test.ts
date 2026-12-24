import fs from "fs/promises"
import path from "path"
import { describe, expect } from "bun:test"
import { Effect, Layer } from "effect"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { FSUtil } from "@opencode/util/fs-util"
import { makeLocationNode } from "@opencode/util/effect/app-node"
import { Config } from "@opencode/core/config"
import { Environment } from "@opencode/core/environment/index"
import { FileAccess } from "@opencode/core/file-access"
import { FileMutation } from "@opencode/core/file-mutation"
import { FileSeen } from "@opencode/core/file-seen"
import { FileWrite } from "@opencode/core/file-write"
import { Flag } from "@opencode/core/flag"
import { Formatter } from "@opencode/core/formatter"
import { InstructionDiscovery } from "@opencode/core/instruction-discovery"
import { Location } from "@opencode/core/location"
import { Permission } from "@opencode/core/permission"
import { AbsolutePath } from "@opencode/core/schema"
import { Session } from "@opencode/core/session"
import { SessionInstructions } from "@opencode/core/session/instructions"
import { Skill } from "@opencode/core/skill"
import { Tool } from "@opencode/core/tool"
import { EditTool } from "@opencode/core/tool/plugin/edit"
import { ReadTool } from "@opencode/core/tool/plugin/read"
import { WriteTool } from "@opencode/core/tool/plugin/write"
import { type EnvironmentFilesTransform, transformEnvironmentFiles } from "./fixture/environment"
import { location } from "./fixture/location"
import { withTempDir } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { executeTool, registerToolPlugin, toolIdentity } from "./lib/tool"

const toolsNode = makeLocationNode({
  name: "test/file-seen-tool-plugins",
  layer: Layer.effectDiscard(
    Effect.all(
      [registerToolPlugin(ReadTool.Plugin), registerToolPlugin(WriteTool.Plugin), registerToolPlugin(EditTool.Plugin)],
      { discard: true },
    ),
  ),
  deps: [
    Tool.node,
    FileAccess.node,
    FileMutation.node,
    FileSeen.node,
    FileWrite.node,
    Environment.node,
    Permission.node,
    SessionInstructions.node,
    InstructionDiscovery.node,
    Skill.node,
    FSUtil.node,
    Location.node,
    Config.node,
    Flag.node,
  ],
})

const it = testEffect(Layer.succeed(Flag.Overrides, undefined))

const mine = Session.ID.make("ses_file_seen_mine")
const other = Session.ID.make("ses_file_seen_other")

const withFiles = <A, E, R>(
  body: (input: {
    readonly file: string
    readonly approvals: string[]
    readonly text: Effect.Effect<string>
    readonly run: (
      sessionID: Session.ID,
      name: "read" | "write" | "edit",
      input?: Record<string, unknown>,
    ) => ReturnType<typeof executeTool>
  }) => Effect.Effect<A, E, R>,
  options: { readonly files?: EnvironmentFilesTransform; readonly format?: (text: string) => string } = {},
) =>
  withTempDir((tmp) => {
    const file = path.join(tmp.path, "shared.txt")
    const approvals: string[] = []
    const text = Effect.promise(() => fs.readFile(file, "utf8"))
    return Effect.gen(function* () {
      yield* Effect.promise(() => fs.writeFile(file, "one\n"))
      const registry = yield* Tool.Service
      return yield* body({
        file,
        approvals,
        text,
        run: (sessionID, name, input) =>
          executeTool(registry, {
            sessionID,
            ...toolIdentity,
            call: { type: "tool-call", id: `call-${name}`, name, input: { path: "shared.txt", ...input } },
          }),
      })
    }).pipe(
      Effect.provide(
        AppNodeBuilder.build(LayerNode.group([Tool.node, toolsNode]), [
          Environment.node.replace(transformEnvironmentFiles(options.files)),
          Location.node.replace(
            Layer.succeed(Location.Service, Location.Service.of(location({ directory: AbsolutePath.make(tmp.path) }))),
          ),
          Permission.node.replace(
            permissionLayer({ assert: (input) => Effect.sync(() => void approvals.push(input.action)) }),
          ),
          Formatter.node.mock({
            file: (target) =>
              Effect.promise(async () => {
                if (!options.format) return false
                await fs.writeFile(target.absolute, options.format(await fs.readFile(target.absolute, "utf8")))
                return true
              }),
          }),
          SessionInstructions.node.mock({ discover: () => Effect.void }),
          Config.node.replace(Config.testLayer()),
        ]),
      ),
    )
  })

const refused = (reason: string) => ({
  status: "error",
  error: { message: expect.stringContaining(reason) },
})

describe("FileSeen", () => {
  it.live("refuses to overwrite what another session saved since the last read, without asking approval", () =>
    withFiles(({ approvals, run, text }) =>
      Effect.gen(function* () {
        yield* run(mine, "read")
        yield* run(other, "read")
        expect(yield* run(other, "write", { content: "one\ntwo\n" })).toMatchObject({ status: "completed" })
        approvals.length = 0

        expect(yield* run(mine, "write", { content: "one\nthree\n" })).toMatchObject(
          refused("changed after you last read"),
        )
        expect(yield* text).toBe("one\ntwo\n")
        expect(approvals).toEqual([])

        yield* run(mine, "read")
        expect(yield* run(mine, "write", { content: "one\ntwo\nthree\n" })).toMatchObject({ status: "completed" })
        expect(yield* text).toBe("one\ntwo\nthree\n")
      }),
    ),
  )

  it.live("lets only one of several sessions that read the same version overwrite it", () =>
    withFiles(({ run, text }) =>
      Effect.gen(function* () {
        const sessions = ["a", "b", "c", "d"].map((name) => ({ name, id: Session.ID.make(`ses_file_seen_${name}`) }))
        yield* Effect.forEach(sessions, (session) => run(session.id, "read"))
        const results = yield* Effect.forEach(
          sessions,
          (session) => run(session.id, "write", { content: session.name }),
          { concurrency: "unbounded" },
        )
        const saved = sessions.filter((_, index) => results[index].status === "completed")
        expect(saved).toHaveLength(1)
        expect(yield* text).toBe(saved[0].name)
      }),
    ),
  )

  it.live("refuses an existing file the session never read, and creates a new one", () =>
    withFiles(({ run, text }) =>
      Effect.gen(function* () {
        expect(yield* run(mine, "write", { content: "mine" })).toMatchObject(refused("you have not read it"))
        expect(yield* text).toBe("one\n")

        // A session that wrote a file knows it. Another one that picked the same name does not.
        expect(yield* run(mine, "write", { path: "new.txt", content: "a" })).toMatchObject({ status: "completed" })
        expect(yield* run(mine, "write", { path: "new.txt", content: "b" })).toMatchObject({ status: "completed" })
        expect(yield* run(other, "write", { path: "new.txt", content: "c" })).toMatchObject(refused("have not read it"))
      }),
    ),
  )

  it.live("does not take an edit of a changed file for having read the change", () =>
    withFiles(({ file, run, text }) =>
      Effect.gen(function* () {
        yield* run(mine, "read")
        yield* Effect.promise(() => fs.writeFile(file, "one\ntwo\n"))
        expect(yield* run(mine, "edit", { oldString: "one", newString: "1" })).toMatchObject({ status: "completed" })
        expect(yield* run(mine, "write", { content: "1\nthree\n" })).toMatchObject(
          refused("changed after you last read"),
        )
        expect(yield* text).toBe("1\ntwo\n")
      }),
    ),
  )

  it.live("overwrites after its own edit and write, also when a formatter changed the saved text", () =>
    withFiles(
      ({ file, run, text }) =>
        Effect.gen(function* () {
          yield* Effect.promise(() => fs.writeFile(file, "\uFEFFone\n"))
          yield* run(mine, "read")
          expect(yield* run(mine, "edit", { oldString: "one", newString: "two" })).toMatchObject({
            status: "completed",
          })
          expect(yield* text).toBe("\uFEFFTWO\n")
          expect(yield* run(mine, "write", { content: "three\n" })).toMatchObject({ status: "completed" })
          expect(yield* run(mine, "write", { content: "four\n" })).toMatchObject({ status: "completed" })
          expect(yield* text).toBe("\uFEFFFOUR\n")
        }),
      { format: (text) => text.toUpperCase() },
    ),
  )

  it.live("remembers the version a read showed, not one saved while it ran", () =>
    withFiles(
      ({ run, text }) =>
        Effect.gen(function* () {
          expect(yield* run(mine, "read")).toMatchObject({ output: { content: "one\n" } })
          expect(yield* run(mine, "write", { content: "mine" })).toMatchObject(refused("changed after you last read"))
          expect(yield* text).toBe("one\ntwo\n")
        }),
      {
        files: (files) => ({
          read: (target, range) =>
            files
              .read(target, range)
              .pipe(
                Effect.tap((file) =>
                  Buffer.from(file.bytes).toString() === "one\n"
                    ? Effect.promise(() => fs.writeFile(target, "one\ntwo\n"))
                    : Effect.void,
                ),
              ),
        }),
      },
    ),
  )

  it.live("tells versions of a file too large to read at once apart", () =>
    withFiles(({ file, run }) =>
      Effect.gen(function* () {
        const large = "0123456789\n".repeat(50_000)
        yield* Effect.promise(() => fs.writeFile(file, large))
        yield* run(mine, "read")
        yield* Effect.promise(() => fs.writeFile(file, `${large}more\n`))
        expect(yield* run(mine, "write", { content: "small" })).toMatchObject(refused("changed after you last read"))
        yield* run(mine, "read")
        expect(yield* run(mine, "write", { content: "small" })).toMatchObject({ status: "completed" })
      }),
    ),
  )
})
