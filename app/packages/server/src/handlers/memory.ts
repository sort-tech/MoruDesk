import { Config } from "@opencode/core/config"
import { MoruDeskInstructions } from "@opencode/core/instructions/morudesk"
import { Memory } from "@opencode/core/memory"
import { ConflictError } from "@opencode/protocol/errors"
import { FSUtil } from "@opencode/util/fs-util"
import { Global } from "@opencode/util/global"
import { Effect, Semaphore } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import path from "node:path"
import { Api } from "../api"

export const MemoryHandler = HttpApiBuilder.group(Api, "server.memory", (handlers) =>
  Effect.gen(function* () {
    const global = yield* Global.Service
    const fs = yield* FSUtil.Service
    const instructions = path.join(global.config, "AGENTS.md")
    const base = path.join(global.config, MoruDeskInstructions.BASE_FILE)
    const lock = Semaphore.makeUnsafe(1)
    const files = Effect.provide(yield* Effect.context<FSUtil.Service | Global.Service>())
    const read = (target: string) =>
      Memory.load(target).pipe(
        files,
        Effect.catchIf(FSUtil.isAccessDenied, () => Effect.undefined),
        Effect.orDie,
      )

    return handlers
      .handle(
        "memory.get",
        Effect.fnUntraced(function* () {
          const config = yield* Config.Service
          const entries = yield* config.entries()
          const own = (yield* read(base))?.text
          return {
            enabled: Memory.enabled(entries),
            auto: Memory.auto(entries),
            base: own === undefined ? null : { path: base, content: own },
            instructions: {
              path: instructions,
              content: (yield* read(instructions))?.text ?? "",
            },
            groups: yield* Memory.groups().pipe(files, Effect.orDie),
          }
        }),
      )
      .handle(
        "memory.change",
        Effect.fnUntraced(function* (ctx) {
          const result = yield* Memory.change(ctx.payload).pipe(files, Effect.orDie)
          if (result === "missing")
            return yield* new ConflictError({ resource: "memory", message: "This memory no longer exists." })
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle("memory.instructions", (ctx) =>
        lock.withPermit(
          Effect.gen(function* () {
            const current = yield* Memory.load(instructions).pipe(files, Effect.orDie)
            if ((current?.text ?? "") !== ctx.payload.previous)
              return yield* new ConflictError({
                resource: "instructions",
                message: "The instructions changed since they were opened.",
              })
            const content = ctx.payload.content.trim()
            yield* (
              content === ""
                ? fs.remove(instructions, { force: true })
                : Memory.save(instructions, current, content + "\n").pipe(files)
            ).pipe(Effect.orDie)
            return HttpApiSchema.NoContent.make()
          }),
        ),
      )
  }),
)
