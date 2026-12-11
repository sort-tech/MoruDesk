// MultiCode: when the agent finishes a file people can look at (an HTML game or chart, an image, a PDF, a Markdown
// page, a CSV table, audio or video), open it beside the chat the way an editor's preview does. Code and other text
// files stay closed: there is nothing to preview.
import { createEffect, untrack } from "solid-js"
import type { SessionMessageAssistantTool, SessionMessageInfo } from "@opencode/client/promise"
import type { MountedSession } from "@opencode/plugin/gui"
import { artifactKind, type ArtifactKind } from "@opencode/util/artifact"
import { usePluginHost } from "@/runtime/plugin/host"

const PREVIEWABLE = new Set<ArtifactKind>(["html", "svg", "image", "pdf", "markdown", "mermaid", "table", "audio", "video"])

/** Paths written to `generated/` by scripts and the media tools, as their output prints them. */
// A path from a drive, `\\\\server`, `~` or `/` may have spaces in its folders (`C:\Users\a\Default Project\generated\`);
// a relative one only in the file name. The file name ends at its extension.
const FILE = String.raw`[^\\/"'\`<>|\r\n:*?]+?\.[A-Za-z0-9]{2,8}(?=$|[\s"'\`<>|),;:\]]|\.(?:\s|$))`
const GENERATED = new RegExp(
  String.raw`(?:[A-Za-z]:[\\/]|\\\\|~[\\/]|(?<![\w.~])\/)(?:[^\\/"'\`<>|\r\n:*?]+[\\/])*generated[\\/]` +
    FILE +
    String.raw`|(?<![\w\\/.-])(?:[\w.-]+[\\/])*generated[\\/]` +
    FILE,
  "g",
)

export function previewable(path: string) {
  // artifactKind calls anything unknown "video"; only a known extension counts.
  return /\.[A-Za-z0-9]+$/.test(path) && PREVIEWABLE.has(artifactKind(path)) && artifactKind(path) !== "text"
    && (artifactKind(path) !== "video" || /\.(mp4|m4v|webm|mov|ogv|mkv)$/i.test(path))
}

function text(tool: SessionMessageAssistantTool) {
  if (tool.state.status !== "completed") return ""

  return tool.state.content.map((item) => ("text" in item && typeof item.text === "string" ? item.text : "")).join("\n")
}

/** The files a finished tool call produced, in order, without repeats. */
export function producedFiles(tool: SessionMessageAssistantTool): string[] {
  if (tool.state.status !== "completed") return []
  const input = tool.state.input
  const found: string[] = []

  if ((tool.name === "write" || tool.name === "edit") && typeof input.path === "string") found.push(input.path)

  if (tool.name === "patch" && typeof input.patchText === "string")
    for (const match of input.patchText.matchAll(/^\*\*\* (?:Add|Update) File: (.+)$/gm)) found.push(match[1].trim())

  // Scripts (shell) and MCP tools such as the media server report what they saved under generated/.
  if (tool.name !== "write" && tool.name !== "edit" && tool.name !== "patch" && tool.name !== "read")
    for (const match of text(tool).matchAll(GENERATED)) found.push(match[0].replace(/[.,;:]+$/, ""))

  return [...new Set(found)].filter(previewable)
}

/** Opens each previewable file once, as its tool call finishes while the session is on screen. */
export function createAutoPreview(session: () => MountedSession) {
  const host = usePluginHost()
  const since = Date.now()
  const seen = new Set<string>()

  createEffect(() => {
    const view = session()
    const messages: readonly SessionMessageInfo[] = view.id ? view.server.data.session.message.list(view.id) : []

    untrack(() => {
      for (const message of messages) {
        if (message.type !== "assistant") continue

        for (const part of message.content) {
          if (part.type !== "tool" || part.state.status !== "completed") continue
          // History loaded with the session is not reopened, only what finishes from now on.
          if ((part.time.completed ?? part.time.created) < since) continue
          const id = `${view.key}\n${part.id}`

          if (seen.has(id)) continue
          seen.add(id)

          for (const path of producedFiles(part)) host.links.open({ href: path, session: view, background: true })
        }
      }
    })
  })
}
