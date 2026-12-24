import { Show } from "solid-js"
import type { MountedSession } from "@opencode/plugin/gui"
import { SessionServerPanel, type McpControllers } from "./server-panel"
import { ContextSummary, createContextUsage, type ContextUsage } from "./context-summary"

export type DetailsPanelProps = {
  session: MountedSession
  /** The header trigger's usage, so the popover and its trigger share one catalog. The drawer makes its own. */
  usage?: ContextUsage
  shown?: boolean
  mobile?: boolean
  /** Shown in the info column: the extension lists fold open in place. */
  side?: boolean
  /** The plugin instance's MCP controllers, which outlive each panel. */
  mcp: McpControllers
  /** Closes the popover that shows the panel, once an action opened something beside it. */
  onClose?: () => void
}

export default function SessionDetailsPanel(props: DetailsPanelProps) {
  const usage =
    props.usage ??
    createContextUsage(
      () => props.session,
      () => props.shown !== false,
    )

  return (
    <div
      data-component="session-summary-panel"
      data-mobile={props.mobile || undefined}
      data-side={props.side || undefined}
    >
      <Show when={props.session.id}>
        <ContextSummary
          session={props.session}
          usage={usage}
          shown={props.shown !== false}
          onClose={props.onClose}
        />
      </Show>
      <Show when={props.session.project}>
        <SessionServerPanel
          session={props.session}
          directory={props.session.directory}
          shown={props.shown !== false}
          mobile={props.mobile}
          inline={props.side}
          mcp={props.mcp}
          onClose={props.onClose}
        />
      </Show>
    </div>
  )
}
