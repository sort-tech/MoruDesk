// MultiCode: session info in a column of its own beside the conversation. It is not a tab of the side region: it takes
// that region's place, keeps one width, and is divided from the conversation by a line rather than a gap.
import { createMemo, createSignal, Show, type Accessor, type JSX } from "solid-js"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Tooltip } from "@opencode/ui/tooltip"
import type { MountedSession, PanelSidebar, SessionScreen } from "@opencode/plugin/gui"
import { BuiltinPanel } from "@opencode/plugin/gui/builtin"
import { PanelContext } from "@opencode/plugin/gui/host"
import { useLanguage } from "@/runtime/i18n/language"
import { INFO_PANEL_WIDTH } from "@/session/session-panel-width"
import { createPanelMotion, guardClosingFocus, panelOpacity } from "@/shell/panel-motion"
import { usePluginHost } from "./host"
import { panelInput } from "./panels"
import { Contribution } from "./render"

/** The one panel plugins offer for the info column, and how far open it is. */
export function createInfoRegion(input: {
  opened: Accessor<boolean>
  /** A change shows the new state without motion, e.g. switching to another session's layout. */
  identity: Accessor<unknown>
  view: Accessor<MountedSession>
  screen: SessionScreen
}) {
  const host = usePluginHost()
  const item = createMemo(() => host.items(BuiltinPanel).find((entry) => entry.value.region === "info"))
  const open = createMemo(() => input.opened() && !!item())

  const tab = createMemo(() => {
    const entry = item()

    return entry?.value.list(panelInput(input.view, input.screen, { open: open() ? [entry.value.id] : [] }))[0]
  })

  const [column, setColumn] = createSignal<HTMLDivElement>()
  const [content, setContent] = createSignal<HTMLDivElement>()

  const motion = createPanelMotion({
    open,
    identity: input.identity,
    element: column,
    distance: () => INFO_PANEL_WIDTH,
    // The column's real width moves the conversation's edge; the contents keep theirs, pinned to that edge.
    paint: (closed) => {
      column()?.style.setProperty("width", `${INFO_PANEL_WIDTH * (1 - closed)}px`)
      content()?.style.setProperty("opacity", panelOpacity(closed))
    },
  })

  return { item, tab, open, motion, content, setColumn, setContent, view: input.view, screen: input.screen }
}

export type InfoRegionModel = ReturnType<typeof createInfoRegion>

export function InfoRegion(props: {
  region: InfoRegionModel
  sidebar: PanelSidebar
  /** The row has no room for both, so the column covers the conversation's end instead of narrowing it. */
  over: boolean
  onClose: () => void
  /** The session's review toggle, which keeps its place at the row's end. */
  toggle: JSX.Element
}) {
  const language = useLanguage()
  const motion = props.region.motion

  guardClosingFocus({
    root: props.region.content,
    closing: () => !props.region.open() && motion.present(),
    target: () => document.querySelector<HTMLElement>('[data-slot="session-info-toggle"]') ?? undefined,
  })

  return (
    <div
      ref={props.region.setColumn}
      data-slot="session-info-column"
      class="h-full shrink-0 overflow-hidden bg-v2-background-bg-base"
      classList={{
        "absolute inset-y-0 end-0 z-20": props.over,
        relative: !props.over,
        "[content-visibility:hidden]": !motion.present(),
      }}
    >
      <Show when={motion.mounted() && props.region.item()}>
        {(item) => (
          <aside
            ref={props.region.setContent}
            id="info-panel"
            data-focus-scope
            tabIndex={-1}
            aria-label={props.region.tab()?.title}
            aria-hidden={!props.region.open()}
            class="absolute inset-y-0 start-0 flex flex-col border-s border-v2-border-border-base bg-v2-background-bg-base outline-none"
            style={{ width: `${INFO_PANEL_WIDTH}px` }}
          >
            <div class="flex h-12 shrink-0 items-center gap-1 ps-3 pe-[var(--session-header-inset-end,12px)]">
              <h2 class="min-w-0 truncate text-[13px] font-[530] leading-[var(--line-height-compact)] text-v2-text-text-base">
                {props.region.tab()?.title}
              </h2>
              <div class="flex-1 self-stretch" aria-hidden="true" data-tauri-drag-region />
              <Tooltip value={language.t("common.close")} placement="bottom">
                <IconButton
                  icon={<Icon name="close" />}
                  variant="ghost-muted"
                  size="large"
                  aria-label={language.t("common.close")}
                  onClick={props.onClose}
                />
              </Tooltip>
              <div class="size-7 shrink-0">{props.toggle}</div>
            </div>
            <div class="min-h-0 flex-1">
              <PanelContext.Provider
                value={{
                  visible: props.region.open,
                  present: motion.present,
                  placement: () => "side",
                  reserve: () => false,
                  animate: () => true,
                  sidebar: props.sidebar,
                  open: () => (props.region.open() ? [item().value.id] : []),
                }}
              >
                <Contribution plugin={item().plugin}>
                  {() =>
                    item().value.render(
                      panelInput(props.region.view, props.region.screen, {
                        get tab() {
                          return props.region.tab() ?? { id: item().value.id, title: "" }
                        },
                      }),
                    )
                  }
                </Contribution>
              </PanelContext.Provider>
            </div>
          </aside>
        )}
      </Show>
    </div>
  )
}
