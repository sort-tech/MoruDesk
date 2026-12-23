// MultiCode: the session info button. It shows the session's context usage and toggles the session info
// column beside the conversation (context usage and extensions), instead of the upstream details popover.
import { Button } from "@opencode/ui/button"
import { Keybind } from "@opencode/ui/keybind"
import { Tooltip } from "@opencode/ui/tooltip"
import { Show } from "solid-js"
import { Command, usePlugin, type MountedSession } from "@opencode/plugin/gui"
import { ContextTrigger, createContextUsage } from "./context-summary"

/** The panel the button toggles, by `<plugin id>:<panel id>`. */
export const DETAILS_PANEL = "details:main"

type DetailsProps = {
  session: MountedSession
  active: boolean
}

/** The session info button of one timeline header. Cached timelines each keep their own. */
export function DetailsHeader(props: DetailsProps) {
  return (
    <Show when={props.session.id}>
      <DetailsButton session={props.session} active={props.active} />
    </Show>
  )
}

function DetailsButton(props: DetailsProps) {
  const ctx = usePlugin()
  const keybinds = ctx.keybinds
  const usage = createContextUsage(
    () => props.session,
    () => props.active,
  )
  const open = () => ctx.layout.state(DETAILS_PANEL, props.session) === "visible"
  const toggle = () => {
    usage.catalog.retry()
    ctx.layout.toggle(DETAILS_PANEL, props.session)
  }

  // Only the visible timeline owns the shortcut. It leaves with this component.
  ctx.add(Command, (): Command | undefined =>
    props.active
      ? {
          id: "toggle",
          title: ctx.t("command.toggle"),
          group: ctx.t("command.category.view"),
          section: "session",
          bind: "mod+shift+y",
          run: toggle,
        }
      : undefined,
  )

  const keybind = () => [...keybinds.keybind(`${ctx.id}.toggle`)]

  return (
    <Tooltip
      placement="bottom"
      value={
        <>
          {ctx.t("tooltip")}
          <Show when={keybind().length > 0}>
            <Keybind keys={keybind()} variant="neutral" />
          </Show>
        </>
      }
    >
      <Button
        type="button"
        variant="ghost-muted"
        class="group shrink-0"
        data-slot="session-info-toggle"
        aria-controls="info-panel"
        style={{ padding: "0 6px", color: "var(--v2-text-text-faint)" }}
        aria-label={ctx.t("title")}
        aria-expanded={open()}
        data-pressed={open() || undefined}
        onClick={toggle}
      >
        <ContextTrigger usage={usage} />
      </Button>
    </Tooltip>
  )
}
