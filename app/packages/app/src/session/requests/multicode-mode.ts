// MultiCode: Claude Code style approval modes. The app answers permission requests itself in these modes; anything a
// mode leaves out still asks.
import type { PermissionRequest } from "@opencode/client/promise"

export type ApprovalMode = "manual" | "acceptEdits" | "auto"

/** Shell commands that delete, install, or reach outside the project still ask in the auto mode. */
// A verb counts after a quote or a path too (`bash -c "rm -rf x"`, `/bin/rm`, `C:\\Windows\\del`), with or without `.exe`.
const RISKY =
  /(^|[\s;&|(`"'\\/])(rm|rmdir|unlink|shred|del|erase|rd|remove-item|ri|format|mkfs\S*|dd|diskpart|reg|sudo|chmod|chown|kill|pkill|taskkill|shutdown|reboot|stop-computer|restart-computer|rimraf)(\.exe)?(?=$|[\s;&|)`"'])|\b(pip3?|npm|pnpm|yarn|bun|brew|apt(-get)?|winget|choco|scoop|gem|cargo|conda)\s+(add|install|i|uninstall|remove)\b|\bgit(\.exe)?\s+(-[Cc]\s+("[^"]*"|'[^']*'|\S+)\s+|-c\s+\S+\s+|--[\w-]+(=\S+)?\s+)*(push|reset\s+--hard|clean|checkout\s+--|branch\s+-D)\b|\b(curl|wget|iwr|invoke-webrequest|irm|invoke-restmethod)\b[^|]*\|\s*(sh|bash|zsh|iex|invoke-expression|python3?)\b|\bmv\b|\bmove-item\b|(^|[^0-9&>])>{1,2}\s*(?!&|\/dev\/null|\$null|nul\b)[^\s&]/i

/** Deleting from inside another tool, or a PowerShell script the filter cannot read. */
const HIDDEN = /\bfind\b[^;&|]*\s-delete\b|\bshutil\.rmtree\b|\bos\.(remove|unlink|rmdir|removedirs)\b|\.(rm|rmSync|unlink|unlinkSync|rmdir|rmdirSync|rmtree)\s*\(|\b(powershell|pwsh)(\.exe)?\b[^;&|]*\s-e(nc(odedcommand)?)?\s/i

export function riskyCommand(command: string) {
  return RISKY.test(command) || HIDDEN.test(command)
}

/** The same without deleting, for a command the user told the model to delete with. */
const DELETE_VERB = /(^|[\s;&|(`"'\\/])(rm|rmdir|unlink|shred|del|erase|remove-item|rd|ri|rimraf)(\.exe)?(?=$|[\s;&|)`"'])/gi
const ENCODED = /\b(powershell|pwsh)(\.exe)?\b[^;&|]*\s-e(nc(odedcommand)?)?\s/i

function riskyBesidesDeleting(command: string) {
  return RISKY.test(command.replace(DELETE_VERB, "$1")) || ENCODED.test(command)
}

type Request = Pick<PermissionRequest, "action" | "resources" | "metadata">

/** Actions that only look: reading files, searching the project, loading a skill. */
const LOOK = new Set(["read", "glob", "grep", "skill", "todo", "todowrite", "question"])

/** Secrets and keys stay behind a question in every mode. */
const SECRET = /(^|[\\/])(\.env(\..*)?|.*\.(pem|key|p12|pfx)|id_(rsa|ed25519)[^\\/]*|credentials(\.json)?)$/i

/** A picture of the page only looks; saving it to a file does not. */
function pictures(request: Request) {
  const input = request.metadata?.input

  return request.action === "browse_screenshot" && !(!!input && typeof input === "object" && "path" in input && input.path)
}

function looks(request: Request) {
  if (pictures(request)) return true

  return LOOK.has(request.action) && !request.resources.some((resource) => SECRET.test(resource) && !/\.env\.example$/i.test(resource))
}

/** The server marks a delete the user's own message told the model to do (core/src/permission/deletion.ts). */
const ordered = (request: Request) => request.metadata?.ordered === true

/** A patch that removes a file the user did not say to delete. */
function deletes(request: Request) {
  if (ordered(request)) return false
  const files = request.metadata?.files

  return Array.isArray(files) && files.some((file) => !!file && typeof file === "object" && "status" in file && file.status === "deleted")
}

/**
 * Whether the mode approves this request without asking.
 * - manual: only looking (reading, searching) runs on its own.
 * - acceptEdits: also creating and changing files in the project; deleting a file and every command ask.
 * - auto: also commands, web lookups, browser control and tools such as image generation, except risky commands;
 *   deleting a file and anything outside the project ask.
 * A delete the user did not order never gets here: the server marks it `required`, which no mode answers.
 * - plan (the Plan agent): only looking, whatever the mode; the Plan agent cannot change files anyway.
 */
export function modeApproves(mode: ApprovalMode, request: Request, agent?: string) {
  if (looks(request)) return true

  if (mode === "manual" || agent === "plan") return false

  if (request.action === "edit") return !deletes(request) && !request.resources.some((resource) => SECRET.test(resource))

  if (mode === "acceptEdits") return false

  if (request.action === "external_directory") return false

  if (request.action === "shell")
    return !request.resources.some(ordered(request) ? riskyBesidesDeleting : riskyCommand)

  return true
}

type SessionInfo = { readonly agent?: string; readonly parentID?: string | null }

/**
 * What the mode does with a request of `sessionID`: approves it, leaves it to the user, or needs `load` first.
 * A subagent runs as its own agent, so a session that works for one in Plan mode, however far up, counts as Plan too.
 * A parent this client has not loaded could be in Plan mode, so nothing that would depend on it is approved before.
 */
export function decide(
  mode: ApprovalMode,
  request: Request,
  sessionID: string,
  get: (sessionID: string) => SessionInfo | undefined,
): "approve" | "ask" | { readonly load: string } {
  if (modeApproves(mode, request, "plan")) return "approve"

  if (!modeApproves(mode, request)) return "ask"

  const seen = new Set<string>()
  let id: string | null | undefined = sessionID

  while (id && !seen.has(id)) {
    const session = get(id)

    if (!session) return { load: id }

    if (session.agent === "plan") return "ask"
    seen.add(id)
    id = session.parentID
  }

  return "approve"
}
