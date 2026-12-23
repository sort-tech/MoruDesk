import { describe, expect } from "bun:test"
import { Config } from "@opencode/core/config"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { Environment } from "@opencode/core/environment/index"
import { Location } from "@opencode/core/location"
import { Memory } from "@opencode/core/memory"
import { AbsolutePath } from "@opencode/core/schema"
import { Session } from "@opencode/core/session"
import { Tool } from "@opencode/core/tool"
import { MemoryTool } from "@opencode/core/tool/plugin/memory"
import { Document, Info } from "@opencode/schema/config"
import { FSUtil } from "@opencode/util/fs-util"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { Global } from "@opencode/util/global"
import { Effect, Layer, Stream } from "effect"
import path from "node:path"
import { tempGlobalLayer } from "./fixture/global"
import { location } from "./fixture/location"
import { testEffect } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { executeTool, registerToolPlugin, toolDefinitions, toolIdentity, toolNodeReplacements } from "./lib/tool"

const FOLDER = AbsolutePath.make("/work/영업")
const it = testEffect(
  AppNodeBuilder.build(LayerNode.group([Tool.node, FSUtil.node, Global.node]), [
    ...toolNodeReplacements(),
    Global.node.replace(tempGlobalLayer),
  ]),
)

const setup = (options: { memory?: boolean; local?: boolean } = {}) =>
  Effect.gen(function* () {
    yield* registerToolPlugin(MemoryTool.Plugin, { event: { subscribe: () => Stream.never } }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Config.testLayer([
            new Document({
              type: "document",
              info: new Info(options.memory === undefined ? {} : { memory: options.memory }),
            }),
          ]),
          Layer.succeed(
            Environment.Service,
            Environment.Service.of(
              Environment.make(Environment.localID, Environment.makeMemoryDriver(), {
                local: options.local !== false,
                path,
              }),
            ),
          ),
          Layer.succeed(
            Location.Service,
            Location.Service.of(location({ directory: FOLDER }, { projectDirectory: FOLDER })),
          ),
          permissionLayer({ assert: () => Effect.void }),
        ),
      ),
    )
    const registry = yield* Tool.Service
    const call = (input: typeof MemoryTool.Input.Type) =>
      Effect.map(
        executeTool(registry, {
          sessionID: Session.ID.make("ses_memory_tool_test"),
          ...toolIdentity,
          call: { type: "tool-call", id: "call-memory", name: MemoryTool.name, input },
        }),
        (result) => ({ result, text: JSON.stringify(result) }),
      )
    return { registry, call }
  })

describe("MemoryTool", () => {
  it.live("is there unless memory is off", () =>
    Effect.gen(function* () {
      const names = Effect.fnUntraced(function* (memory?: boolean) {
        const { registry } = yield* setup({ memory })
        return (yield* toolDefinitions(registry)).map((tool) => tool.name)
      })
      expect(yield* Effect.scoped(names(false))).not.toContain(MemoryTool.name)
      expect(yield* Effect.scoped(names())).toContain(MemoryTool.name)
    }),
  )

  it.live("saves for every conversation or the folder, reads details and deletes", () =>
    Effect.gen(function* () {
      const { call } = yield* setup()
      const saved = yield* call({ action: "save", text: "보고서는 표로 받는다" })
      expect(saved.result).toMatchObject({
        status: "completed",
        metadata: { status: "saved", scope: "all", text: "보고서는 표로 받는다" },
      })
      expect((yield* call({ action: "save", text: "보고서는 표로 받는다" })).text).toContain("Already remembered")
      yield* call({ action: "save", text: "양식은 3단", scope: "folder", detail: "첫째 단은 요약" })
      expect(yield* Memory.list(null)).toEqual([{ text: "보고서는 표로 받는다" }])
      expect(yield* Memory.list(FOLDER)).toMatchObject([{ text: "양식은 3단" }])

      expect((yield* call({ action: "read" })).text).toContain("- 양식은 3단 (more)")
      expect((yield* call({ action: "read", text: "양식은 3단 (more)" })).text).toContain("첫째 단은 요약")

      // Part of a memory is enough while only one has it.
      expect((yield* call({ action: "delete", text: "3단" })).result).toMatchObject({
        metadata: { status: "deleted", scope: "folder", text: "양식은 3단" },
      })
      expect(yield* Memory.list(FOLDER)).toEqual([])
    }),
  )

  it.live("asks for the exact text when several match, and deletes nothing", () =>
    Effect.gen(function* () {
      const { call } = yield* setup()
      yield* call({ action: "save", text: "월요일 회의는 10시" })
      yield* call({ action: "save", text: "화요일 회의는 11시" })
      expect((yield* call({ action: "delete", text: "회의" })).text).toContain("Several memories match")
      expect((yield* call({ action: "delete", text: "휴가" })).text).toContain("No memory matches")
      expect((yield* call({ action: "delete" })).text).toContain("No memory matches")
      expect(yield* Memory.list(null)).toHaveLength(2)
    }),
  )

  it.live("refuses secrets without repeating them, long texts, and a remote folder", () =>
    Effect.gen(function* () {
      const { call } = yield* setup({ local: false })
      const secret = yield* call({ action: "save", text: "서버 비밀번호는 abcd1234", detail: "메모" })
      expect(secret.result).toMatchObject({ metadata: { status: "refused", reason: "password" } })
      expect(secret.text).not.toContain("abcd1234")
      expect((yield* call({ action: "save", text: "참고", detail: "주민번호 900101-1234567" })).text).toContain(
        "resident registration number",
      )
      expect((yield* call({ action: "save", text: "가".repeat(Memory.MAX_TEXT + 1) })).text).toContain("Too long")
      expect((yield* call({ action: "save", text: "양식", scope: "folder" })).text).toContain("another computer")
      expect(yield* Memory.list(null)).toEqual([])
    }),
  )
})
