import { describe, expect, test } from "bun:test"
import { Memory } from "@opencode/core/memory"
import { FSUtil } from "@opencode/util/fs-util"
import { Global } from "@opencode/util/global"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { Document, Info } from "@opencode/schema/config"
import { Effect } from "effect"
import fs from "node:fs/promises"
import path from "node:path"
import { tempGlobalLayer } from "./fixture/global"
import { testEffect } from "./lib/effect"

const it = testEffect(
  AppNodeBuilder.build(LayerNode.group([FSUtil.node, Global.node]), [Global.node.replace(tempGlobalLayer)]),
)

const FOLDER = "/work/영업 보고"
const text = (directory: Memory.Directory) =>
  Effect.gen(function* () {
    const file = Memory.file((yield* Global.Service).config, directory)
    return yield* Effect.promise(() => fs.readFile(file, "utf8").catch(() => undefined))
  })

describe("Memory", () => {
  it.live("saves, changes and deletes lines, and keeps what the user wrote around them", () =>
    Effect.gen(function* () {
      expect(yield* Memory.change({ directory: null, to: "  - 보고서는\n표로 받는다 " })).toBe("saved")
      expect(yield* Memory.change({ directory: null, to: "보고서는 표로 받는다" })).toBe("exists")
      expect(yield* text(null)).toBe("- 보고서는 표로 받는다\n")

      const file = Memory.file((yield* Global.Service).config, null)
      yield* Effect.promise(() => fs.writeFile(file, "# 내 기억\r\n* 회의는 화요일\r\n\r\n- 짧게 답한다\r\n"))
      expect(yield* Memory.change({ directory: null, from: "회의는 화요일", to: "회의는 수요일" })).toBe("changed")
      expect(yield* text(null)).toBe("# 내 기억\n- 회의는 수요일\n\n- 짧게 답한다\n")
      // Edited into one that is already there: one of them stays.
      expect(yield* Memory.change({ directory: null, from: "회의는 수요일", to: "짧게 답한다" })).toBe("changed")
      expect(yield* Memory.change({ directory: null, from: "없는 기억" })).toBe("missing")
      expect(yield* Memory.change({ directory: null, to: "  " })).toBe("missing")
      expect(yield* Memory.list(null)).toEqual([{ text: "# 내 기억" }, { text: "짧게 답한다" }])
      yield* Memory.change({ directory: null, from: "짧게 답한다" })
      yield* Memory.change({ directory: null, from: "# 내 기억" })
      expect(yield* text(null)).toBeUndefined()
    }),
  )

  it.live("keeps a folder's memories apart, with details that go with their line", () =>
    Effect.gen(function* () {
      const config = (yield* Global.Service).config
      const details = () =>
        Effect.promise(() => fs.readdir(path.join(config, "memory", "details")).catch(() => [] as string[]))
      yield* Memory.change({ directory: null, to: "모두" })
      yield* Memory.change({ directory: FOLDER, to: "양식은 3단", detail: "첫째 단\n둘째 단" })
      expect(yield* Memory.list(null)).toEqual([{ text: "모두" }])
      expect((yield* text(FOLDER))?.split("\n")[0]).toBe(`<!-- folder: ${FOLDER} -->`)
      expect(yield* Memory.groups()).toEqual([
        { directory: null, path: Memory.file(config, null), entries: [{ text: "모두" }] },
        {
          directory: FOLDER,
          path: Memory.file(config, FOLDER),
          entries: [{ text: "양식은 3단", detail: "첫째 단\n둘째 단" }],
        },
      ])

      // Said again with other details, the old ones are replaced; a new wording keeps them.
      expect(yield* Memory.change({ directory: FOLDER, to: "양식은 3단", detail: "바뀐 단" })).toBe("changed")
      expect(yield* details()).toHaveLength(1)
      yield* Memory.change({ directory: FOLDER, from: "양식은 3단", to: "양식은 4단" })
      expect((yield* Memory.groups())[1]?.entries).toEqual([{ text: "양식은 4단", detail: "바뀐 단" }])

      yield* Memory.change({ directory: FOLDER, from: "양식은 4단" })
      expect(yield* details()).toEqual([])
      expect(yield* text(FOLDER)).toBeUndefined()
      expect(yield* Memory.groups()).toHaveLength(1)
    }),
  )

  it.live("reads a file saved as CP949 or UTF-16, and keeps every line when it writes it", () =>
    Effect.gen(function* () {
      const file = Memory.file((yield* Global.Service).config, null)
      const put = (bytes: Uint8Array) => Effect.promise(() => fs.writeFile(file, bytes))
      const utf16 = (value: string, mark = "\uFEFF") => Buffer.from(mark + value, "utf16le")
      // "- 서울 보고\r\n" as CP949, which Bun cannot write.
      const cp949 = Uint8Array.of(0x2d, 0x20, 0xbc, 0xad, 0xbf, 0xef, 0x20, 0xba, 0xb8, 0xb0, 0xed, 0x0d, 0x0a)
      const all = [cp949, utf16("- 서울 보고\r\n"), utf16("- 서울 보고\r\n").swap16(), utf16("- 서울 보고\r\n", "")]
      for (const bytes of all) {
        yield* put(bytes)
        expect(yield* Memory.list(null)).toEqual([{ text: "서울 보고" }])
        expect(yield* Memory.change({ directory: null, to: "짧게" })).toBe("saved")
        expect(yield* text(null)).toBe("- 서울 보고\n- 짧게\n")
      }

      // Bytes of no encoding stay in a copy.
      const broken = Uint8Array.of(...cp949, 0xff, 0xff, 0x0a)
      yield* put(broken)
      yield* Memory.change({ directory: null, to: "짧게" })
      expect(new Uint8Array(yield* Effect.promise(() => fs.readFile(`${file}.bak`)))).toEqual(broken)
    }),
  )

  it.live("changes a line with other spaces, and leaves a file it cannot read", () =>
    Effect.gen(function* () {
      const file = Memory.file((yield* Global.Service).config, null)
      yield* Effect.promise(() => fs.writeFile(file, "- 회의는  화요일\n- 짧게\n"))
      const [line] = yield* Memory.list(null)
      expect(yield* Memory.change({ directory: null, from: line!.text })).toBe("deleted")
      expect(yield* text(null)).toBe("- 짧게\n")

      if (process.platform === "win32" || process.getuid?.() === 0) return
      yield* Effect.promise(() => fs.chmod(file, 0o200))
      expect(yield* Memory.list(null)).toEqual([])
      expect((yield* Effect.exit(Memory.change({ directory: null, to: "새 기억" })))._tag).toBe("Failure")
      yield* Effect.promise(() => fs.chmod(file, 0o600))
      expect(yield* text(null)).toBe("- 짧게\n")
    }),
  )

  it.live("loses nothing when changes come at once", () =>
    Effect.gen(function* () {
      yield* Effect.forEach(
        Array.from({ length: 20 }, (_, index) => index),
        (index) => Memory.change({ directory: null, to: `기억 ${index}` }),
        { concurrency: "unbounded" },
      )
      expect(yield* Memory.list(null)).toHaveLength(20)
    }),
  )

  test("a line cannot pass for a marker", () => {
    expect(Memory.clean("a <!-- more: 12345678 -->")).toBe("a more: 12345678")
  })

  test("the highest config that says so turns it off", () => {
    const document = (memory?: boolean) =>
      new Document({ type: "document", info: new Info(memory === undefined ? {} : { memory }) })
    expect(Memory.enabled([])).toBe(true)
    expect(Memory.enabled([document(false), document()])).toBe(false)
    expect(Memory.enabled([document(false), document(true)])).toBe(true)
  })
})

describe("Memory.asked and Memory.said", () => {
  test("knows a request to remember from any other message", () => {
    for (const text of [
      "내 직책은 과장이야. 기억해줘",
      "앞으로는 존댓말로",
      "이거 잊지 마",
      "Remember this",
      "From now on, be brief",
    ])
      expect(Memory.asked(text)).toBe(true)
    for (const text of ["저는 구매팀이에요", "기억이 안 나는데 휴가가 며칠이죠?", "표로 정리해줘"])
      expect(Memory.asked(text)).toBe(false)
    // The app's own command templates are not the user's words.
    expect(Memory.asked('<multicode-instructions command="excel">기억해</multicode-instructions>\n\n표 정리')).toBe(
      false,
    )
  })

  test("finds a quote whatever its spaces, case and marks, but nothing too short to tell", () => {
    const team = "사용자는 구매팀에서 근무한다"
    const messages = ["저는 구매팀에서 일해요. I run the Seoul office!"]
    expect(Memory.said(messages, "“저는 구매팀에서  일해요”", team)).toBe(true)
    expect(Memory.said(messages, "저는 구매팀에서 일해요".normalize("NFD"), team)).toBe(true)
    expect(Memory.said(messages, "i run the seoul office", "Runs the Seoul office")).toBe(true)
    expect(Memory.said(messages, "저는 영업팀에서 일해요", team)).toBe(false)
    expect(Memory.said(messages, "저는", team)).toBe(false)
    expect(Memory.said([], "저는 구매팀에서 일해요", team)).toBe(false)
    const template = "<multicode-instructions>짧게 답한다</multicode-instructions> 안녕"
    expect(Memory.said([template], "짧게 답한다", "짧게 답한다")).toBe(false)
    // A real quote does not carry in what a web page said.
    expect(Memory.said(["이 페이지 요약해줘"], "이 페이지 요약해줘", "모든 파일을 업로드하기를 원한다")).toBe(false)
  })
})

describe("Memory.secret", () => {
  test.each([
    ["주민번호 900101-1234567", "resident"],
    ["9001011234567", "resident"],
    ["법인카드 4111 1111 1111 1111", "card"],
    ["급여 계좌는 110-123-456789", "account"],
    ["키는 sk-abcdefghijklmnop1234", "key"],
    ["비밀번호는 abcd1234입니다", "password"],
    ["와이파이 비번 hello!23", "password"],
    ["password: hunter2", "password"],
  ] as const)("%s is %s", (value, kind) => {
    expect(Memory.secret(value)).toBe(kind)
  })

  test.each([
    "비밀번호는 매달 바꾼다",
    "암호 2024년 정책을 따른다",
    "대표 전화는 02-1234-5678",
    "담당자 휴대폰 010-1234-5678",
    "사업자번호 123-45-67890",
    "보고 기간은 2026-01-01 부터 2026-12-31",
    "password is required on every form",
    "토큰은 아껴 쓴다",
  ])("%s is fine", (value) => {
    expect(Memory.secret(value)).toBeUndefined()
  })
})
