export * as MoruDeskInstructions from "./morudesk.js"

import { InstructionDiscovery } from "../instruction-discovery.js"
import { Memory } from "../memory.js"

/**
 * MoruDesk's own instructions in the global config folder. The desktop app writes this file and replaces it on every
 * update (desktop/src/main/multicode-config-files.ts), so the user's instructions stay apart, in AGENTS.md.
 */
export const BASE_FILE = "MORUDESK.md"

/** Local models have small contexts and every request carries this, so only the newest lines go in. */
export const LIMITS = {
  all: { lines: 100, bytes: 8 * 1024 },
  folder: { lines: 50, bytes: 4 * 1024 },
} as const

const encoder = new TextEncoder()

/** The newest memories within both limits, and how many older ones that leaves out. New ones are added at the end. */
export function newest(content: string, limit: { readonly lines: number; readonly bytes: number }) {
  const lines = Memory.parse(content).map((line) => `- ${line.text}${line.detail ? " (more)" : ""}`)
  const kept: string[] = []
  let bytes = 0

  for (const line of lines.toReversed()) {
    bytes += encoder.encode(line).byteLength + 1
    if (kept.length === limit.lines || bytes > limit.bytes) break
    kept.unshift(line)
  }

  return { lines: kept, omitted: lines.length - kept.length }
}

/** A memory file as an instruction, or undefined when it has nothing in it. */
export function memory(path: string, content: string | undefined, scope: keyof typeof LIMITS) {
  const { lines, omitted } = newest(content ?? "", LIMITS[scope])
  if (lines.length === 0 && omitted === 0) return undefined

  return new InstructionDiscovery.File({
    path,
    content: [
      `What the user asked you to remember in earlier conversations, for ${scope === "all" ? "every conversation" : "work in this folder"}. Follow it. Change it only with the memory tool, never by editing the file.`,
      ...(lines.some((line) => line.endsWith(" (more)"))
        ? ["A line ending in (more) has details: read them with the memory tool when they matter."]
        : []),
      ...(omitted > 0
        ? [`(${omitted} older lines are left out here. The memory tool's read action lists them all.)`]
        : []),
      "",
      ...lines,
    ].join("\n"),
  })
}

/** Said in place of memories, so the model neither looks for the file nor claims to remember. */
export const none = (path: string) =>
  new InstructionDiscovery.File({ path, content: "The user has not asked you to remember anything yet." })

export const off = (path: string) =>
  new InstructionDiscovery.File({
    path,
    content:
      "The user turned memory off, so nothing is remembered between conversations and there is no memory tool. Do not write to this file. If they ask you to remember something, say that memory is off and can be turned on in Settings > Instructions & memory (설정 > 지침과 기억).",
  })
