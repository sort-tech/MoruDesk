// MultiCode: Claude Code style approval modes. The app answers permission requests itself in these modes; anything a
// mode leaves out still asks.
import type { PermissionRequest } from "@opencode/client/promise"

export type ApprovalMode = "manual" | "acceptEdits" | "auto"

/** Shell commands that delete, install, or reach outside the project still ask in the auto mode. */
const RISKY =
  /(^|[\s;&|(`])(rm|rmdir|unlink|shred|del|erase|rd|remove-item|ri|format|mkfs\S*|dd|diskpart|reg|sudo|chmod|chown|kill|pkill|taskkill|shutdown|reboot|stop-computer|restart-computer)(?=$|[\s;&|)`])|\b(pip3?|npm|pnpm|yarn|bun|brew|apt(-get)?|winget|choco|scoop|gem|cargo|conda)\s+(add|install|i|uninstall|remove)\b|\bgit\s+(push|reset\s+--hard|clean|checkout\s+--|branch\s+-D)\b|\b(curl|wget|iwr|invoke-webrequest|irm|invoke-restmethod)\b[^|]*\|\s*(sh|bash|zsh|iex|invoke-expression|python3?)\b|\bmv\b|\bmove-item\b|(^|[^0-9&>])>{1,2}\s*(?!&|\/dev\/null|\$null|nul\b)[^\s&]/i

export function riskyCommand(command: string) {
  return RISKY.test(command)
}

/** Whether the mode approves this request without asking. */
export function modeApproves(mode: ApprovalMode, request: Pick<PermissionRequest, "action" | "resources">) {
  if (mode === "manual") return false

  // File writes and edits inside the project.
  if (request.action === "edit" || request.action === "read") return true

  if (mode === "acceptEdits") return false

  // Files outside the project still ask.
  if (request.action === "external_directory") return false

  if (request.action === "shell") return !request.resources.some(riskyCommand)

  return true
}
