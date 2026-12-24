// MoruDesk: what a permission request is about, in words a person who has never seen a shell can weigh. The words come
// from the request itself, never from the model, and a command this cannot place is shown as it is.
import type { PermissionRequest } from "@opencode/client/promise"

export type PermissionKind =
  | "delete"
  | "power"
  | "stop"
  | "install"
  | "publish"
  | "script"
  | "command"
  | "create"
  | "edit"
  | "secret"
  | "read"
  | "outside"
  | "web"
  | "search"
  | "browser"
  | "helper"
  | "skill"
  | "tool"

export type PermissionSummary = {
  readonly kind: PermissionKind
  /** What it touches: files, addresses, or a tool's name. */
  readonly targets: readonly string[]
  /** What runs, as written. The user approves all of it, so it is always on screen. */
  readonly technical: readonly string[]
}

type Request = Pick<PermissionRequest, "action" | "resources" | "metadata">

const START = String.raw`(?:^|[\s;&|({"'\\/])`
const END = String.raw`(?:\.exe)?(?=$|[\s;&|)}"'])`
const verb = (names: string) => new RegExp(`${START}(?:${names})${END}`, "i")

// Most serious first: a command that does two of these is named by the first.
const COMMANDS: readonly (readonly [PermissionKind, RegExp])[] = [
  ["delete", verb("rm|rmdir|unlink|shred|del|erase|rd|ri|remove-item|rimraf|clear-recyclebin|clear-content")],
  ["power", verb("shutdown|reboot|stop-computer|restart-computer")],
  ["stop", verb("kill|pkill|killall|taskkill|stop-process|spps")],
  [
    "install",
    /\b(?:pip3?|npm|pnpm|yarn|bun|brew|apt(?:-get)?|winget|choco|scoop|gem|cargo|conda)\s+(?:add|install|i|uninstall|remove|upgrade)\b/i,
  ],
  ["publish", /\bgit(?:\.exe)?\s[^;&|]*?\bpush\b|\b(?:npm|pnpm|yarn|bun)\s+publish\b/i],
  ["script", /^\s*(?:&\s*)?["']?(?:[^\s"']*[\\/])?(?:mc-python|python3?|py|node)(?:\.exe|\.cmd)?["']?(?=\s|$)/i],
]

const SECRET = /(^|[\\/])(\.env(\..*)?|.*\.(pem|key|p12|pfx)|id_(rsa|ed25519)[^\\/]*|credentials(\.json)?)$/i

const ACTIONS: Readonly<Record<string, PermissionKind>> = {
  external_directory: "outside",
  webfetch: "web",
  websearch: "search",
  subagent: "helper",
  task: "helper",
  skill: "skill",
  glob: "read",
  grep: "read",
  list: "read",
}

const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item) => typeof item === "string") : [])

function commandKind(command: string): PermissionKind {
  return COMMANDS.find(([, pattern]) => pattern.test(command))?.[0] ?? "command"
}

function fileStatuses(request: Request) {
  const files = request.metadata?.files

  if (!Array.isArray(files)) return []

  return files.map((file: unknown) =>
    !!file && typeof file === "object" && "status" in file ? String(file.status) : "modified",
  )
}

export function summarizePermission(request: Request): PermissionSummary {
  const resources = request.resources
  // What the server found this deletes without the user having asked (core/src/permission/deletion.ts).
  const deleting = strings(request.metadata?.deleting)

  if (request.action === "shell" || request.action === "bash") {
    const kinds = resources.map(commandKind)
    const kind = deleting.length > 0 ? "delete" : (COMMANDS.find(([item]) => kinds.includes(item))?.[0] ?? "command")

    return {
      kind,
      // First, since a long command can scroll the part that deletes out of view.
      targets: deleting,
      technical: resources.filter((resource) => !deleting.includes(resource)),
    }
  }

  if (request.action === "edit") {
    const statuses = fileStatuses(request)
    const deletes = deleting.length > 0 || statuses.includes("deleted")
    const creates = statuses.length > 0 && statuses.every((status) => status === "added")

    return {
      kind: deletes ? "delete" : creates ? "create" : "edit",
      targets: [...new Set([...resources, ...deleting])],
      technical: [],
    }
  }

  if (request.action === "read")
    return {
      kind: resources.some((resource) => SECRET.test(resource)) ? "secret" : "read",
      targets: resources,
      technical: [],
    }

  if (request.action.startsWith("browse_"))
    return { kind: "browser", targets: resources.filter((item) => item !== "*"), technical: [] }

  const kind = Object.hasOwn(ACTIONS, request.action) ? ACTIONS[request.action]! : "tool"

  if (kind === "tool") return { kind, targets: [request.action], technical: resources.filter((item) => item !== "*") }

  return { kind, targets: resources.filter((item) => item !== "*"), technical: [] }
}
