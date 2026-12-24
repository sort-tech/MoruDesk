// MultiCode: puts the MultiCode configuration (instructions, commands, skills and the media tool) that the setup
// ships in resources/config into OpenCode's global config folder, and registers the media tool in opencode.json.
// Node only, no Electron, so tests can run it on temporary folders.
import { createHash } from "node:crypto"
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"
import { ownInstructions } from "./multicode-instructions"

/** What the app last put there: each file's path, relative with `/`, and its SHA-256. */
export type Manifest = { files: Record<string, string> }

export type Action =
  /** Missing, or what the app put there before and nobody changed since: write the bundled file. */
  | { type: "write"; path: string }
  /** Already there before the app managed the folder (an earlier install.cmd): keep a copy, then write. */
  | { type: "backup"; path: string }
  /** The app put it there, nobody changed it, and the bundle no longer has it. */
  | { type: "delete"; path: string }
  /** The user's AGENTS.md from when it also held the app's instructions: keep a copy, then leave only theirs. */
  | { type: "split"; path: string }

export const MANIFEST = ".multicode-config.json"
export const BACKUP = ".multicode-backup"
/**
 * The app's instructions. The bundle has them as AGENTS.md, which the official OpenCode on PCs without the app reads;
 * here they go to a file of their own (core/src/instructions/morudesk.ts loads it), so AGENTS.md is the user's.
 */
export const INSTRUCTIONS = "MORUDESK.md"
export const USER_INSTRUCTIONS = "AGENTS.md"
const INSTRUCTIONS_NOTE =
  "<!-- MoruDesk 가 관리하는 기본 지침입니다. 업데이트하면 새로 바뀌니, 내 지침은 같은 폴더의 AGENTS.md 에 적으세요. -->\n\n"
export const MEDIA_SERVER = "media"
export const MEDIA_SCRIPT = "mcp/media-mcp.py"

/**
 * The changes that bring the folder to the bundle without losing anyone's edits. `target` has the hash of each file
 * named in the bundle or the manifest that exists in the folder. A file someone changed after the app wrote it stays,
 * except the app's own instructions, which always follow the app.
 */
export function planDeploy(input: {
  bundle: Record<string, string>
  manifest: Manifest | undefined
  target: Record<string, string | undefined>
}): { actions: Action[]; manifest: Manifest } {
  const actions: Action[] = []
  const files: Record<string, string> = {}
  const before = input.manifest?.files ?? {}

  for (const [file, hash] of Object.entries(input.bundle)) {
    const current = input.target[file]
    const written = before[file]

    if (current === hash) {
      files[file] = hash
      continue
    }

    // Deleted after the app wrote it: someone did not want it, so it stays away.
    if (current === undefined && written !== undefined) {
      files[file] = written
      continue
    }

    if (current === undefined || (input.manifest && current === written)) {
      actions.push({ type: "write", path: file })
      files[file] = hash
      continue
    }

    if (!input.manifest || file === INSTRUCTIONS) {
      actions.push({ type: "backup", path: file })
      files[file] = hash
      continue
    }

    // Changed by someone: theirs stays, and stays theirs on the next update too.
    if (written !== undefined) files[file] = written
  }

  // On Windows and macOS file names ignore case, so a file the bundle only renamed by case is the same file.
  const kept = new Set(Object.keys(input.bundle).map((file) => file.toLowerCase()))

  for (const [file, written] of Object.entries(before)) {
    if (kept.has(file.toLowerCase())) continue
    if (input.target[file] === written) actions.push({ type: "delete", path: file })
  }

  return { actions, manifest: { files } }
}

const digest = (content: Buffer) => createHash("sha256").update(content).digest("hex")

const hash = (file: string) => digest(readFileSync(file))

function listFiles(root: string, dir = ""): string[] {
  return readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith(".")) return []
    const file = dir ? `${dir}/${entry.name}` : entry.name
    if (entry.isDirectory()) return listFiles(root, file)
    return entry.isFile() ? [file] : []
  })
}

function readManifest(file: string): Manifest | undefined {
  try {
    const value = JSON.parse(readFileSync(file, "utf8"))
    return value && typeof value.files === "object" && value.files ? { files: value.files } : undefined
  } catch {
    return undefined
  }
}

/** Copies the bundle into the config folder by `planDeploy`'s rules and returns what it did. */
export function deployConfig(source: string, target: string, now = new Date()): Action[] {
  const contents = new Map(
    listFiles(source).map((file) => {
      const content = readFileSync(path.join(source, file))
      return file === USER_INSTRUCTIONS
        ? [INSTRUCTIONS, Buffer.concat([Buffer.from(INSTRUCTIONS_NOTE), content])]
        : [file, content]
    }),
  )
  const bundle = Object.fromEntries([...contents].map(([file, content]) => [file, digest(content)]))
  const manifestFile = path.join(target, MANIFEST)
  const manifest = readManifest(manifestFile)
  const user = path.join(target, USER_INSTRUCTIONS)
  // The first run that keeps them apart. Someone who had deleted the app's instructions still does without them.
  const separating = contents.has(INSTRUCTIONS) && manifest?.files[INSTRUCTIONS] === undefined
  const before = manifest?.files[USER_INSTRUCTIONS]
  if (separating && manifest && before !== undefined && !existsSync(user)) manifest.files[INSTRUCTIONS] = before
  const names = new Set([...Object.keys(bundle), ...Object.keys(manifest?.files ?? {})])
  const existing = Object.fromEntries(
    [...names].map((file) => {
      const full = path.join(target, file)
      return [file, existsSync(full) ? hash(full) : undefined]
    }),
  )
  const plan = planDeploy({ bundle, manifest, target: existing })
  const stamp = now.toISOString().replace(/[-:]/g, "").slice(0, 15)

  for (const action of plan.actions) {
    const to = path.join(target, action.path)

    if (action.type === "delete") {
      rmSync(to, { force: true })
      continue
    }

    if (action.type === "backup") {
      const backup = path.join(target, BACKUP, stamp, action.path)
      mkdirSync(path.dirname(backup), { recursive: true })
      renameSync(to, backup)
    }
    mkdirSync(path.dirname(to), { recursive: true })
    writeFileSync(to, contents.get(action.path)!)
  }

  if (separating && existsSync(user)) {
    const text = decodeText(readFileSync(user))
    const own = ownInstructions(text, contents.get(INSTRUCTIONS)!.toString("utf8"))

    if (
      own !==
      text
        .replace(/^\uFEFF/, "")
        .replaceAll("\r\n", "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
    ) {
      const backup = path.join(target, BACKUP, stamp, USER_INSTRUCTIONS)
      mkdirSync(path.dirname(backup), { recursive: true })
      copyFileSync(user, backup)
      if (own === "") rmSync(user, { force: true })
      else writeFileSync(user, own + "\n", "utf8")
      plan.actions.push({ type: "split", path: USER_INSTRUCTIONS })
    }
  }

  const next = JSON.stringify(plan.manifest, null, 2) + "\n"
  if (plan.actions.length > 0 || !manifest || readFileSync(manifestFile, "utf8") !== next) {
    mkdirSync(target, { recursive: true })
    writeFileSync(manifestFile, next, "utf8")
  }

  return plan.actions
}

// Notepad may have saved it as CP949 ("euc-kr" here) or UTF-16. As in util/src/text-encoding.ts, which the main process
// cannot import.
function decodeText(bytes: Buffer) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes)
  for (const encoding of ["utf-8", "euc-kr"]) {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(bytes)
    } catch {}
  }
  return bytes.toString("utf8")
}

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value)

/** A media entry MultiCode wrote: the installer's PowerShell tool or this Python one, in this config folder. */
function isOurs(command: unknown, configDir: string) {
  if (!Array.isArray(command)) return false
  const mcp = path.join(configDir, "mcp").toLowerCase().replaceAll("\\", "/")

  return command.some((part) => {
    if (typeof part !== "string") return false
    const value = part.toLowerCase().replaceAll("\\", "/")
    return value === `${mcp}/media-mcp.py` || value === `${mcp}/media-mcp.ps1`
  })
}

/**
 * opencode.json with the media tool registered, or undefined when nothing changes. A media entry someone set up
 * themselves stays as it is; one MultiCode wrote is moved to this Python and script, keeping its environment (the
 * gateway address, key and model names the app filled in).
 */
export function withMedia(config: Json, python: string, configDir: string): Json | undefined {
  const command = [python, path.join(configDir, ...MEDIA_SCRIPT.split("/"))]
  const mcp = isObject(config["mcp"]) ? config["mcp"] : {}
  const current = mcp[MEDIA_SERVER]

  if (current !== undefined && !(isObject(current) && isOurs(current["command"], configDir))) return undefined

  const environment = {
    ...(isObject(current) && isObject(current["environment"]) ? current["environment"] : {}),
    PYTHONUTF8: "1",
  }
  const next = {
    ...(isObject(current) ? current : {}),
    type: "local",
    command,
    environment,
    enabled: isObject(current) && typeof current["enabled"] === "boolean" ? current["enabled"] : true,
  }

  if (JSON.stringify(next) === JSON.stringify(current)) return undefined
  return { ...config, mcp: { ...mcp, [MEDIA_SERVER]: next } }
}

/**
 * Registers the media tool in the global opencode.json (or opencode.jsonc), creating opencode.json when there is none.
 * A file that is not plain JSON, such as one with comments, is left alone. Returns whether it wrote the file.
 */
export function registerMedia(configDir: string, python: string): boolean {
  if (!existsSync(path.join(configDir, ...MEDIA_SCRIPT.split("/")))) return false
  // The same file OpenCode's own config updates write (core Config.update): the last of these that exists. Saving the
  // gateway then fills the media entry in the file that has it.
  const file =
    ["opencode.json", "opencode.jsonc"]
      .map((name) => path.join(configDir, name))
      .filter((item) => existsSync(item))
      .at(-1) ?? path.join(configDir, "opencode.json")
  let config: Json = {}

  if (existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"))
      if (!isObject(parsed)) return false
      config = parsed
    } catch {
      return false
    }
  }

  const next = withMedia(config, python, configDir)
  if (!next) return false
  mkdirSync(configDir, { recursive: true })
  writeFileSync(file, JSON.stringify(next, null, 2) + "\n", "utf8")
  return true
}
