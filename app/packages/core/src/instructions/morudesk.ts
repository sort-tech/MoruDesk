export * as MoruDeskInstructions from "./morudesk.js"

import { InstructionDiscovery } from "../instruction-discovery.js"

/**
 * MoruDesk's own instructions in the global config folder. The desktop app writes this file and replaces it on every
 * update (desktop/src/main/multicode-config-files.ts), so the user's instructions stay apart, in AGENTS.md.
 */
export const BASE_FILE = "MORUDESK.md"

/** What the user asked the assistant to remember, one line each, in the global config folder. */
export const MEMORY_FILE = "memory.md"

/** Local models have small contexts and every request carries this, so only the newest lines go in. */
export const MEMORY_MAX_LINES = 100
export const MEMORY_MAX_BYTES = 8 * 1024

const encoder = new TextEncoder()

/** The newest lines within both limits, and how many older ones that leaves out. New memories are added at the end. */
export function newest(content: string) {
  const lines = content.split(/\r?\n/).filter((line) => line.trim() !== "")
  const kept: string[] = []
  let bytes = 0

  for (const line of lines.toReversed()) {
    bytes += encoder.encode(line).byteLength + 1
    if (kept.length === MEMORY_MAX_LINES || bytes > MEMORY_MAX_BYTES) break
    kept.unshift(line)
  }

  return { lines: kept, omitted: lines.length - kept.length }
}

/**
 * The memory file as an instruction. With nothing saved it still says so when `announce` is set, so a model told to
 * use the file does not go looking for it, which asks the user for access to a folder outside the project.
 */
export function memory(path: string, content: string | undefined, announce: boolean) {
  const { lines, omitted } = newest(content ?? "")

  if (lines.length === 0 && omitted === 0) {
    if (!announce) return undefined
    return new InstructionDiscovery.File({ path, content: "The user has not asked you to remember anything yet." })
  }

  return new InstructionDiscovery.File({
    path,
    content: [
      "What the user asked you to remember in earlier conversations. Follow it. It is already loaded, so read the file only before changing it.",
      ...(omitted > 0 ? [`(${omitted} older lines are left out here. They are in the file.)`] : []),
      "",
      ...lines,
    ].join("\n"),
  })
}
