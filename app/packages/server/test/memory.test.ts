import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Memory } from "@opencode/schema/memory"
import { Effect, Schema } from "effect"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { startServer } from "./fixture/server"

it.live("shows and changes instructions and memories, and turns memory off", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("opencode-memory-endpoint-")))
    const global = path.join(tmp.path, "global")
    const project = path.join(tmp.path, "project")
    yield* Effect.promise(async () => {
      await fs.mkdir(global, { recursive: true })
      await fs.mkdir(project, { recursive: true })
      await fs.writeFile(path.join(global, "MORUDESK.md"), "base")
    })
    const server = yield* startServer(global)
    const send = (method: string, route: string, body?: unknown) =>
      Effect.promise(async () => {
        const url = new URL(`/api/experimental/${route}`, server.base)
        const response = await fetch(url, {
          method,
          headers: { ...server.headers, "content-type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
        return { status: response.status, text: await response.text() }
      })
    const get = Effect.map(send("GET", "memory"), (response) =>
      Schema.decodeUnknownSync(Schema.fromJsonString(Memory.Info))(response.text),
    )

    const first = yield* get
    expect(first).toMatchObject({ enabled: true, auto: true, base: { content: "base" }, instructions: { content: "" } })
    expect(first.groups.map((group) => group.entries)).toEqual([[]])

    expect((yield* send("POST", "memory", { directory: project, to: "양식은 3단", detail: "요약" })).status).toBe(204)
    expect((yield* send("POST", "memory", { directory: null, to: "짧게" })).status).toBe(204)
    expect((yield* send("POST", "memory", { directory: null, from: "없음" })).status).toBe(409)
    expect((yield* get).groups.map((group) => [group.directory, group.entries])).toEqual([
      [null, [{ text: "짧게" }]],
      [project, [{ text: "양식은 3단", detail: "요약" }]],
    ])

    const write = (previous: string, content: string) => send("PUT", "memory/instructions", { previous, content })
    expect((yield* write("", "표로 쓴다")).status).toBe(204)
    expect((yield* write("", "다른 창")).status).toBe(409)
    expect((yield* get).instructions.content).toBe("표로 쓴다\n")
    expect((yield* write("표로 쓴다\n", " ")).status).toBe(204)
    expect(yield* Effect.promise(() => fs.readdir(global))).not.toContain("AGENTS.md")

    // Saved by Notepad as UTF-16.
    yield* Effect.promise(() => fs.writeFile(path.join(global, "AGENTS.md"), Buffer.from("\uFEFF존댓말로", "utf16le")))
    expect((yield* get).instructions.content).toBe("존댓말로")
    expect((yield* write("존댓말로", "존댓말로 짧게")).status).toBe(204)
    expect(yield* Effect.promise(() => fs.readFile(path.join(global, "AGENTS.md"), "utf8"))).toBe("존댓말로 짧게\n")

    expect((yield* send("PATCH", "config", { memory_auto: false })).status).toBe(204)
    expect(yield* get).toMatchObject({ enabled: true, auto: false })
    expect((yield* send("PATCH", "config", { memory: false })).status).toBe(204)
    const off = yield* get
    expect(off.enabled).toBe(false)
    expect(off.groups).toHaveLength(2)
  }),
)
