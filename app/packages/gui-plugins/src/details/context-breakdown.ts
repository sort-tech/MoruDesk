import type { SessionContextUsageInfo } from "@opencode/client/promise"

/** What fills a session's context, in the order the session info tab lists it. */
export const CONTEXT_PARTS = [
  "messages",
  "mcpTools",
  "systemTools",
  "systemPrompt",
  "skills",
  "mcpInstructions",
  "memory",
] as const

export type ContextPartID = (typeof CONTEXT_PARTS)[number]

export type ContextPartItem = { readonly label: string; readonly tokens: number }

export type ContextPart = {
  readonly id: ContextPartID
  readonly tokens: number
  /** What the part is made of, largest first. Empty for the messages. */
  readonly items: readonly ContextPartItem[]
}

const SYSTEM_SOURCES = new Map<string, ContextPartID>([
  ["core/codemode", "systemTools"],
  ["core/codemode-agents", "systemTools"],
  ["core/mcp-guidance", "mcpInstructions"],
  ["core/skill-guidance", "skills"],
  ["core/instructions", "memory"],
  ["core/cwd-instructions", "memory"],
])

/** The prefix the server gives the tools of an MCP server (`McpTool.name` in core). */
const mcpPrefix = (server: string) => `${server.replace(/[^a-zA-Z0-9_-]/g, "_")}_`

/**
 * Splits `total`, the tokens the provider counted, over the parts of the request. The server estimates the prompt and
 * the tools from their length, so they are scaled by how far its whole estimate was off, and the messages are the rest.
 * The parts therefore always add up to `total`. Parts that hold nothing are left out, except the messages.
 */
export function contextBreakdown(
  usage: Pick<SessionContextUsageInfo, "estimatedTotal" | "window" | "prompt">,
  total: number,
  mcpServers: readonly string[],
): ContextPart[] {
  const { measured } = usage.window
  const scale = measured > 0 && usage.estimatedTotal > 0 ? measured / usage.estimatedTotal : 1
  const prefixes = mcpServers.map(mcpPrefix)

  const entries = [
    ...usage.prompt.system.map((part) => ({ id: SYSTEM_SOURCES.get(part.source) ?? "systemPrompt", part })),
    ...usage.prompt.tools.map((part) => ({
      id: prefixes.some((prefix) => part.label.startsWith(prefix)) ? "mcpTools" : "systemTools",
      part,
    })),
  ]

  const fixed = CONTEXT_PARTS.filter((id) => id !== "messages").flatMap((id): ContextPart[] => {
    const items = entries
      .flatMap((entry): ContextPartItem[] => {
        const tokens = Math.round(entry.part.tokens * scale)

        return entry.id === id && tokens > 0 ? [{ label: entry.part.label, tokens }] : []
      })
      .toSorted((a, b) => b.tokens - a.tokens)

    if (items.length === 0) return []

    return [{ id, tokens: items.reduce((sum, item) => sum + item.tokens, 0), items }]
  })

  const used = fixed.reduce((sum, part) => sum + part.tokens, 0)

  return [{ id: "messages", tokens: Math.max(0, total - used), items: [] }, ...fixed]
}

/** Where automatic compaction can be set to start, as a share of the model's window. */
export const COMPACTION_STARTS = [90, 80, 70, 60, 50, 40, 30] as const

/** The start `buffer` stands for as a share of the window; undefined for a token count or no setting. */
export function compactionStart(buffer: string | number | undefined) {
  const share = String(buffer).match(/^([\d.]+)%$/)?.[1]

  return share === undefined ? undefined : Math.round((100 - Number(share)) * 10) / 10
}
