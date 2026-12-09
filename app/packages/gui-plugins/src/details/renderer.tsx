import { lazy, onCleanup, Suspense } from "solid-js"
import { Panel, Slot, Style, usePanel, type Plugin } from "@opencode/plugin/gui"
import type Details from "./index"
import { DetailsHeader } from "./popover"
import { BuiltinSlot, onIdle } from "@opencode/plugin/gui/builtin"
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

  // MultiCode: the session info tab, toggled by the header button; also the narrow-screen drawer. It is listed only
  // while opened and never chosen for the side panel on its own, so the review toggle does not bring it up.
  const tab = {
    id: "main",
    get title() {
      return ctx.t("title")
    },
    draggable: false,
  }

  const panel: Panel = {
    id: "main",
    region: "side",
    width: 320,
    mobile: {
      get title() {
        return ctx.t("title")
      },
      order: 50,
      kind: "drawer",
      icon: "info",
    },
    list: (input) => (input.open.includes("main") ? [tab] : []),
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

  ctx.add(Panel, () => {
    if (!sessions.current()?.id) return

    return panel
  })
}

export default setup
