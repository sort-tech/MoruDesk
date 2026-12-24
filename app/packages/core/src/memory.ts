export * as Memory from "./memory.js"

import { FSUtil } from "@opencode/util/fs-util"
import { Global } from "@opencode/util/global"
import { TextEncoding } from "@opencode/util/text-encoding"
import type { Entry as ConfigEntry } from "@opencode/schema/config"
import type { Memory as Schema } from "@opencode/schema/memory"
import { Effect, Semaphore } from "effect"
import { createHash, randomBytes } from "node:crypto"
import path from "node:path"

/**
 * MoruDesk: what the assistant remembers for the user. Plain text in the global config folder, one memory a line,
 * so people can read and edit it: memory.md for every conversation, memory/<folder>.md for one folder's work, and
 * memory/details/<id>.md for longer text a line points to.
 */
export const FILE = "memory.md"
const FOLDER = "memory"
const DETAILS = "details"

export const MAX_TEXT = 300
export const MAX_DETAIL = 8_000

/** The scope of a memory: a folder, or every conversation when it is null. */
export type Directory = string | null

export type Line = { readonly text: string; readonly detail?: string }

const DETAIL = /\s*<!-- more: ([0-9a-f]{8}) -->\s*$/
const OWNER = /^<!-- folder: (.+) -->$/

/** On unless the highest-priority config that says anything turns it off. */
const on = (key: "memory" | "memory_auto") => (entries: readonly ConfigEntry[]) => {
  const set = entries.findLast((entry) => entry.type === "document" && entry.info[key] !== undefined)
  return set?.type === "document" ? set.info[key] !== false : true
}

export const enabled = on("memory")

/** Whether the assistant may also remember things the user did not ask it to. */
export const auto = on("memory_auto")

export function parseLine(raw: string): Line | undefined {
  const line = raw.replace(/^\uFEFF/, "").trim()
  const detail = DETAIL.exec(line)?.[1]
  const text = line
    .replace(DETAIL, "")
    .replace(/^[-*]\s+/, "")
    .trim()
  if (text === "" || OWNER.test(text)) return undefined
  return detail === undefined ? { text } : { text, detail }
}

export function parse(content: string) {
  return content.split(/\r?\n/).flatMap((raw) => parseLine(raw) ?? [])
}

/** One line of plain text, whatever was typed or pasted. */
export const clean = (text: string) =>
  text
    .replace(/<!--|-->/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[-*]\s+/, "")

export function file(config: string, directory: Directory) {
  if (directory === null) return path.join(config, FILE)
  // Windows folders are the same whatever the case or slashes they are written with.
  const key = process.platform === "win32" ? directory.replaceAll("\\", "/").toLowerCase() : directory
  const name =
    path
      .basename(directory)
      .replace(/[^\p{L}\p{N}._-]+/gu, "_")
      .slice(0, 40) || "folder"
  return path.join(config, FOLDER, `${name}-${createHash("sha256").update(key).digest("hex").slice(0, 8)}.md`)
}

const detailFile = (config: string, id: string) => path.join(config, FOLDER, DETAILS, `${id}.md`)

/** What a text must not hold to be saved by the model. The user can still write anything in Settings. */
export type Secret = "resident" | "card" | "account" | "key" | "password"

export function secret(text: string): Secret | undefined {
  if (/(?<!\d)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\s*-?\s*[1-8]\d{6}(?!\d)/.test(text)) return "resident"
  if (
    /\b(sk-[\w-]{16,}|gh[pousr]_\w{20,}|AKIA[0-9A-Z]{16}|xox[abprs]-[\w-]{10,}|AIza[\w-]{30,}|eyJ[\w-]{10,}\.eyJ[\w-]+)|-----BEGIN [A-Z ]*PRIVATE KEY/.test(
      text,
    )
  )
    return "key"
  const runs = text.match(/(?<!\d)\d(?:[ -]?\d){9,}(?!\d)/g) ?? []
  if (runs.some((run) => isCard(run.replace(/\D/g, "")))) return "card"
  if (runs.length > 0 && /계좌|통장|account/i.test(text)) return "account"
  const value =
    /(비밀번호|비번|암호|패스워드|password|passwd|pwd|passcode|api[ _-]?key|api ?키|토큰|token|secret)\s*(?:은|는|이|가|:|=|is)?\s*["'`]?([\x21-\x7e]{4,})(?![가-힣])/i.exec(
      text,
    )?.[2]
  return value !== undefined && /[\d!@#$%^&*]/.test(value) ? "password" : undefined
}

function isCard(digits: string) {
  if (digits.length !== 15 && digits.length !== 16) return false
  const sum = [...digits].toReversed().reduce((total, digit, index) => {
    const value = Number(digit) * (index % 2 === 1 ? 2 : 1)
    return total + (value > 9 ? value - 9 : value)
  }, 0)
  return sum % 10 === 0
}

const ASKED =
  /기억\s*(?:해|하|좀|에|시켜)|잊지\s*마|메모\s*(?:해|하|좀)|앞으로|다음부터|이제부터|\b(?:remember|memori[sz]e|don'?t forget|from now on|keep in mind|going forward)\b/i

/** What the user typed, without the instructions a command template puts around it. */
const typed = (message: string) =>
  message.replace(/<multicode-instructions[\s\S]*?<\/multicode-instructions>/g, "").normalize("NFC")

/** Whether the user's message itself asks for something to be remembered. */
export const asked = (message: string) => ASKED.test(typed(message))

/** Letters and digits only: a small model rarely copies spaces and punctuation exactly. */
const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "")

/**
 * Whether the user typed `quote`, and `text` has something of it. The assistant must quote them to remember something
 * on its own, so that a web page, a file or its own conclusion does not become a memory.
 */
export function said(messages: readonly string[], quote: string, text: string) {
  const words = letters(quote.normalize("NFC"))
  if (words.length < 4 || !messages.some((message) => letters(typed(message)).includes(words))) return false
  const memory = letters(text.normalize("NFC"))
  return Array.from({ length: words.length - 1 }, (_, at) => words.slice(at, at + 2)).some((pair) =>
    memory.includes(pair),
  )
}

// The tool, Settings and other conversations change the same few files, so changes go one at a time.
const lock = Semaphore.makeUnsafe(1)

/** A file the user may have saved in any encoding, or undefined without one. Fails when it is there but cannot be read. */
export const load = Effect.fnUntraced(function* (target: string) {
  const fs = yield* FSUtil.Service
  const bytes = yield* fs.readFile(target).pipe(
    Effect.catchIf(
      (error) => error.reason._tag === "NotFound",
      () => Effect.undefined,
    ),
  )
  return bytes && TextEncoding.decode(bytes)
})

/** Writes the file as UTF-8. What could not be read of it stays in a copy beside it. */
export const save = Effect.fnUntraced(function* (
  target: string,
  before: Effect.Success<ReturnType<typeof load>>,
  content: string,
) {
  const fs = yield* FSUtil.Service
  if (before?.lossy) yield* fs.copyFile(target, `${target}.bak`)
  yield* fs.writeWithDirs(target, content)
})

const read = (target: string) =>
  load(target).pipe(
    Effect.catchIf(FSUtil.isAccessDenied, () => Effect.undefined),
    Effect.map((file) => file?.text ?? ""),
  )

export const list = Effect.fn("Memory.list")(function* (directory: Directory) {
  const global = yield* Global.Service
  return parse(yield* read(file(global.config, directory)))
})

export const detail = Effect.fn("Memory.detail")(function* (id: string) {
  const global = yield* Global.Service
  return (yield* read(detailFile(global.config, id))).trim()
})

/** `saved` is a new line, and `changed` one that was there, given another text or details. */
export type Result = "saved" | "exists" | "changed" | "deleted" | "missing"

export const change = Effect.fn("Memory.change")(
  function* (input: {
    readonly directory: Directory
    readonly from?: string
    readonly to?: string
    readonly detail?: string
  }) {
    const fs = yield* FSUtil.Service
    const global = yield* Global.Service
    const target = file(global.config, input.directory)
    // One that is locked for now is not empty: writing it anew would lose what it holds.
    const stored = yield* load(target)
    const content = stored?.text ?? ""
    const lines = content === "" ? [] : content.replace(/\r?\n$/, "").split(/\r?\n/)
    const at = (text: string) => lines.findIndex((raw) => clean(parseLine(raw)?.text ?? "") === clean(text))
    const text = input.to === undefined ? undefined : clean(input.to)
    const twin = text ? at(text) : -1
    const more = input.detail?.trim()
    // Saying a memory again changes nothing, unless it comes with details.
    const index = input.from !== undefined ? at(input.from) : more ? twin : -1

    if (input.from !== undefined && index === -1) return "missing" satisfies Result
    if (input.from === undefined && !text) return "missing" satisfies Result
    if (twin !== -1 && !more && (index === -1 || twin === index)) return "exists" satisfies Result
    const before = index === -1 ? undefined : parseLine(lines[index]!)

    // Without a text, or edited into another memory, the line goes. Otherwise it is written, new or in its place.
    if (!text || (twin !== -1 && twin !== index)) lines.splice(index, 1)
    else {
      const id = more ? randomBytes(4).toString("hex") : before?.detail
      if (more) yield* fs.writeWithDirs(detailFile(global.config, id!), more + "\n")
      const line = `- ${text}${id ? ` <!-- more: ${id} -->` : ""}`
      if (index === -1) lines.push(line)
      else lines[index] = line
    }
    const kept = lines.some((raw) => parseLine(raw)?.detail === before?.detail)
    if (before?.detail && !kept) yield* fs.remove(detailFile(global.config, before.detail), { force: true })

    if (input.directory !== null && !lines.some((raw) => OWNER.test(raw.trim())))
      lines.unshift(`<!-- folder: ${input.directory} -->`)
    if (parse(lines.join("\n")).length === 0) yield* fs.remove(target, { force: true })
    else yield* save(target, stored, lines.join("\n") + "\n")
    return (index === -1 ? "saved" : text ? "changed" : "deleted") satisfies Result
  },
  (effect) => lock.withPermit(effect),
)

/** Every group with something in it, the one for every conversation first, with the details spelled out. */
export const groups = Effect.fn("Memory.groups")(function* () {
  const fs = yield* FSUtil.Service
  const global = yield* Global.Service
  const folder = path.join(global.config, FOLDER)
  const names = yield* fs.readDirectory(folder).pipe(Effect.orElseSucceed(() => [] as string[]))
  const owned = yield* Effect.forEach(
    names.filter((name) => name.endsWith(".md")).toSorted(),
    Effect.fnUntraced(function* (name) {
      const target = path.join(folder, name)
      const content = yield* read(target)
      const directory = content
        .split(/\r?\n/)
        .map((raw) => OWNER.exec(raw.trim())?.[1])
        .find((owner) => owner !== undefined)
      // A renamed or hand-made file belongs to no folder, so no conversation reads it.
      if (!directory || file(global.config, directory) !== target) return []
      return [{ directory, path: target, lines: parse(content) }]
    }),
  )
  return yield* Effect.forEach(
    [
      { directory: null, path: file(global.config, null), lines: yield* list(null) },
      ...owned.flat().filter((group) => group.lines.length > 0),
    ],
    Effect.fnUntraced(function* (group) {
      const entries = yield* Effect.forEach(
        group.lines,
        Effect.fnUntraced(function* (line) {
          const more = line.detail ? yield* detail(line.detail) : ""
          return (more === "" ? { text: line.text } : { text: line.text, detail: more }) satisfies Schema.Entry
        }),
      )
      return { directory: group.directory, path: group.path, entries } satisfies Schema.Group
    }),
  )
})
