import { lazy, onCleanup, Suspense } from "solid-js"
import { Slot, Style, usePanel, type Plugin } from "@opencode/plugin/gui"
import type Details from "./index"
import { DetailsHeader } from "./popover"
import { BuiltinPanel, BuiltinSlot, onIdle } from "@opencode/plugin/gui/builtin"
import type { McpControllers } from "./server-panel"
import type { WorkspaceMoveControllers } from "./workspace-menu"

const setup: Plugin.Setup<typeof Details> = (ctx) => {
  const sessions = ctx.sessions

  // MCP toggles and error dialogs outlive the popover or drawer that started them.
  const mcp: McpControllers = new Map()
  // Moves and their recovery dialogs outlive the location menu, which closes when the user picks a destination.
  const moves: WorkspaceMoveControllers = new Map()

  const DetailsPanel = lazy(() =>
    Promise.all([import("./panel"), import("./details.css?inline")]).then(([panel, css]) => {
      ctx.add(Style, css.default)

      return panel
    }),
  )

  const LocationMenu = lazy(() => import("./location-menu"))
  const LocationWorkspace = lazy(() => import("./location-workspace"))

  // Compile the panel while the app idles, so the first open renders at once.
  onCleanup(
    onIdle(() => {
      void DetailsPanel.preload()
      void LocationMenu.preload()
      void LocationWorkspace.preload()
    }),
  )

  ctx.add(Slot, {
    at: "session.header",
    order: 20,
    render: (input) => <DetailsHeader session={input.session} active={input.active} />,
  })

  ctx.add(Slot, {
    at: "session.location.menu",
    render: (input) => (
      <Suspense>
        <LocationMenu session={input.session} screen={input.screen} shown={input.shown} />
      </Suspense>
    ),
  })

  ctx.add(BuiltinSlot, {
    at: "session.location.workspace",
    render: (input) => (
      <Suspense>
        <LocationWorkspace {...input} moves={moves} />
      </Suspense>
    ),
  })

  // MultiCode: session info, toggled by the header button, in a column of its own rather than a side tab; also the
  // narrow-screen drawer.
  const tab = {
    id: "main",
    get title() {
      return ctx.t("title")
    },
  }

  const panel: BuiltinPanel = {
    id: "main",
    region: "info",
    mobile: {
      get title() {
        return ctx.t("title")
      },
      order: 50,
      kind: "drawer",
      icon: "info",
    },
    list: () => [tab],
    render: (props) => {
      const frame = usePanel()
      const mobile = () => frame.placement() === "mobile"

      return (
        <div class="session-info-tab" data-mobile={mobile() || undefined}>
          <Suspense>
            <DetailsPanel
              mobile={mobile()}
              side={!mobile()}
              shown={frame.visible()}
              session={props.session}
              mcp={mcp}
            />
          </Suspense>
        </div>
      )
    },
  }

  ctx.add(BuiltinPanel, () => {
    if (!sessions.current()?.id) return

    return panel
  })
}

export default setup
