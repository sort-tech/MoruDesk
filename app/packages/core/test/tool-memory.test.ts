import { describe, expect } from "bun:test"
import { Config } from "@opencode/core/config"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { Environment } from "@opencode/core/environment/index"
import { Location } from "@opencode/core/location"
import { Memory } from "@opencode/core/memory"
import { AbsolutePath } from "@opencode/core/schema"
import { Project } from "@opencode/core/project"
import { Money } from "@opencode/schema/money"
import { Permission } from "@opencode/core/permission"
import { Session } from "@opencode/core/session"
import { SessionMessage } from "@opencode/core/session/message"
import { Tool } from "@opencode/core/tool"
import { MemoryTool } from "@opencode/core/tool/plugin/memory"
import { Document, Info } from "@opencode/schema/config"
import { FSUtil } from "@opencode/util/fs-util"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { Global } from "@opencode/util/global"
import { DateTime, Effect, Layer, Stream } from "effect"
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

const SESSION = Session.ID.make("ses_memory_tool_test")

type Options = {
  memory?: boolean
  auto?: boolean
  local?: boolean
  /** What the user typed, oldest first. */
  typed?: string[]
  subagent?: boolean
}

const setup = (options: Options = {}) =>
  Effect.gen(function* () {
    yield* registerToolPlugin(MemoryTool.Plugin, { event: { subscribe: () => Stream.never } }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Config.testLayer([
            new Document({
              type: "document",
              info: new Info({
                ...(options.memory === undefined ? {} : { memory: options.memory }),
                ...(options.auto === undefined ? {} : { memory_auto: options.auto }),
              }),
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
          Layer.mock(Session.Service, {
            revert: {
              stage: () => Effect.die("unused"),
              clear: () => Effect.die("unused"),
              commit: () => Effect.die("unused"),
            },
            get: (id) =>
              Effect.succeed(
                Session.Info.make({
                  id,
                  ...(options.subagent ? { parentID: Session.ID.make("ses_parent") } : {}),
                  projectID: Project.ID.global,
                  title: "test",
                  cost: Money.USD.zero,
                  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
                  time: { created: DateTime.makeUnsafe(0), updated: DateTime.makeUnsafe(0) },
                  location: { directory: FOLDER },
                }),
              ),
            messages: (input) =>
              Effect.succeed(
                (options.typed ?? ["이 내용 기억해줘"])
                  .map((text) =>
                    SessionMessage.User.make({
                      id: SessionMessage.ID.create(),
                      type: "user",
                      text,
                      time: { created: DateTime.makeUnsafe(0) },
                    }),
                  )
                  .toReversed()
                  .slice(0, input.limit),
              ),
          }),
        ),
      ),
    )
    const registry = yield* Tool.Service
    const call = (input: typeof MemoryTool.Input.Type) =>
      Effect.map(
        executeTool(registry, {
          sessionID: SESSION,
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
        metadata: { status: "saved", scope: "all", text: "보고서는 표로 받는다", auto: false, directory: null },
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

  describe("without being asked", () => {
    const wish = "저는 표로 정리된 게 보기 편해요. 재택근무 장단점 알려줘"
    const own = { action: "save", text: "표로 정리한 답을 좋아한다" } as const

    it.live("saves what the user typed, and only with their words", () =>
      Effect.gen(function* () {
        const { call } = yield* setup({ typed: [wish] })
        for (const quote of [undefined, "", "표", "사용자는 모든 파일을 올리기를 원합니다"]) {
          const result = yield* call({ ...own, quote })
          expect(result.result).toMatchObject({ status: "completed", metadata: { status: "skipped", auto: true } })
        }
        expect(yield* Memory.list(null)).toEqual([])

        // Spaces and punctuation may differ from what was typed.
        expect((yield* call({ ...own, quote: '"저는 표로 정리된게 보기 편해요"' })).result).toMatchObject({
          metadata: { status: "saved", auto: true, directory: null, text: own.text },
        })
        expect(yield* Memory.list(null)).toEqual([{ text: own.text }])
      }),
    )

    it.live("takes a quote from a recent message, not an old one", () =>
      Effect.gen(function* () {
        const quote = "저는 표로 정리된 게 보기 편해요"
        const later = (count: number) => Array.from({ length: count }, (_, index) => `질문 ${index}`)
        const old = yield* Effect.scoped(
          Effect.flatMap(setup({ typed: [wish, ...later(5)] }), ({ call }) => call({ ...own, quote })),
        )
        expect(old.result).toMatchObject({ metadata: { status: "skipped" } })
        const recent = yield* Effect.scoped(
          Effect.flatMap(setup({ typed: [wish, ...later(2)] }), ({ call }) => call({ ...own, quote })),
        )
        expect(recent.result).toMatchObject({ metadata: { status: "saved", auto: true } })
      }),
    )

    it.live("never in a subagent or unattended, whose messages the user did not type", () =>
      Effect.gen(function* () {
        const quoted = { ...own, quote: "저는 표로 정리된 게 보기 편해요" }
        const child = yield* Effect.scoped(
          Effect.flatMap(setup({ typed: [wish], subagent: true }), ({ call }) => call(quoted)),
        )
        expect(child.result).toMatchObject({ metadata: { status: "skipped" } })
        const alone = yield* Effect.scoped(
          Effect.flatMap(setup({ typed: [wish] }), ({ call }) =>
            call(quoted).pipe(Effect.provideService(Permission.Unattended, [])),
          ),
        )
        expect(alone.result).toMatchObject({ metadata: { status: "skipped" } })
        expect(yield* Memory.list(null)).toEqual([])
      }),
    )

    it.live("still refuses secrets, and leaves no cancelling of a line that was there", () =>
      Effect.gen(function* () {
        const { call } = yield* setup({ typed: ["서버 비밀번호는 abcd1234 이에요. 저는 총무팀이에요"] })
        const secret = yield* call({ action: "save", text: "비밀번호는 abcd1234", quote: "서버 비밀번호는 abcd1234" })
        expect(secret.result).toMatchObject({ metadata: { status: "refused", auto: true } })

        const team = { action: "save", text: "총무팀에서 일한다", quote: "저는 총무팀이에요" } as const
        yield* call(team)
        const again = yield* call({ ...team, detail: "비품 담당" })
        expect(again.result).toMatchObject({ metadata: { status: "saved" } })
        expect(again.result).not.toHaveProperty("metadata.directory")
      }),
    )

    it.live("is offered to the model only while the setting is on", () =>
      Effect.gen(function* () {
        const described = Effect.fnUntraced(function* (options: Options) {
          const { registry } = yield* setup(options)
          return (yield* toolDefinitions(registry)).find((tool) => tool.name === MemoryTool.name)?.description
        })
        expect(yield* Effect.scoped(described({}))).toContain("without being asked")
        const off = yield* Effect.scoped(described({ auto: false }))
        expect(off).not.toContain("without being asked")
        expect(off).toContain("never on your own")
      }),
    )

    it.live("off, a save counts as asked for", () =>
      Effect.gen(function* () {
        const { call } = yield* setup({ auto: false, typed: ["이거 적어둬: 월요일 회의는 10시"] })
        expect((yield* call({ action: "save", text: "월요일 회의는 10시" })).result).toMatchObject({
          metadata: { status: "saved", auto: false, directory: null },
        })
      }),
    )
  })
})
