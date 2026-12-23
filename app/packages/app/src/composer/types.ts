import type { JSX } from "solid-js"
import type {
  AgentPart,
  AttachmentMentionPart,
  ComposerStore,
  FileAttachmentPart,
  ImageAttachmentPart,
  PathAttachmentPart,
  Prompt,
  SkillPart,
  SessionPart,
} from "./state"

export type ComposerFilePart = FileAttachmentPart

export type ComposerAgentPart = AgentPart

export type ComposerSkillPart = SkillPart

export type ComposerSessionPart = SessionPart

export type ComposerAttachmentMentionPart = AttachmentMentionPart

export type ComposerAttachment = ImageAttachmentPart | PathAttachmentPart

export type ComposerPrompt = Prompt

export type ComposerComment = ComposerStore["context"]["items"][number]

export type ComposerPersistedState = ComposerStore

export type ComposerHistoryEntry = {
  prompt: ComposerPrompt
  metadata?: unknown
}

export type ComposerHistory = {
  entries: (mode: "normal" | "shell") => ComposerHistoryEntry[]
  add: (prompt: ComposerPrompt, mode: "normal" | "shell") => void
  // oxlint-disable-next-line anti-slop/no-unknown-returns -- the editor carries host-owned history metadata without interpreting it
  capture?: () => unknown
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- restore receives the same opaque value supplied by this host's capture or entries
  restore?: (metadata: unknown) => void
}

export type ComposerOption = {
  id: string
  label: string
  /** MoruDesk: drawn before the label, in the menu and on the trigger. */
  icon?: () => JSX.Element
  /** MultiCode: a second line under the label in the menu. */
  description?: string
}

export type ComposerSuggestion = {
  id: string
  kind: "agent" | "attachment" | "command" | "file" | "reference" | "resource" | "skill" | "session" | "history"
  label: string
  title?: string
  trigger?: string
  description?: string
  path?: string
  keybind?: string[]
  recent?: boolean
  history?: ComposerHistoryEntry
  attachment?: ComposerAttachment
  mention?:
    | ComposerFilePart
    | ComposerAgentPart
    | ComposerSkillPart
    | ComposerSessionPart
    | ComposerAttachmentMentionPart
}
