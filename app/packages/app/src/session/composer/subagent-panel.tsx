import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Loader } from "@opencode/ui/loader"
import { createMediaQuery } from "@solid-primitives/media"
import { Schema } from "effect"
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from "solid-js"
import { createStore, reconcile } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { Persistence } from "@/runtime/persistence/schema"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { useServer } from "@/runtime/server/current"
import { subagentFinished, subagentStatusKey, type SubagentStatus } from "@/session/subagent-status"
import { sessionTitle } from "@/session/title"
import { useSettings } from "@/settings/model"
import { errorMessage } from "@/shell/layout/helpers"
import { showToast } from "@/shell/notifications/toast"
import { formatElapsed } from "./activity-chips"
import { Grow } from "./spring-height"
import { SubagentStatusIcon } from "./subagent-bar"
import {
  SUBAGENT_LINGER_MS,
  subagentPanelCounts,
  subagentPanelRows,
  type SubagentPanelRow,
} from "./subagent-panel-rows"

// How long a first press on Stop all waits for the second one.
const CONFIRM_MS = 3_000

const PanelState = Persistence.struct({ open: Persistence.optional(Schema.Boolean) })

// MoruDesk: the conversation's subagents above the composer, on the main screen and on every subagent's, so each is one
// press away from the others. Rows follow `subagentPanelRows`.
export function SubagentPanel(props: {
  sessionID: string
  statusOf: (sessionID: string) => SubagentStatus | undefined
  onOpen: (sessionID: string) => void
  onLeave: () => void
}) {
  const language = useLanguage()
  const server = useServer()
  const settings = useSettings()
  const data = server.ctx.data
  const narrow = createMediaQuery("(max-width: 767px)")
  const [saved, setSaved] = persisted(Persist.global("session.subagents"), PanelState, {})
  const [now, setNow] = createSignal(Date.now())
  const [dismissed, setDismissed] = createStore<Record<string, number | undefined>>({})
  const [stopping, setStopping] = createStore<Record<string, true | undefined>>({})
  const [confirming, setConfirming] = createSignal(false)
  const [focused, setFocused] = createSignal<string>()
  const [view, setView] = createStore<{ rows: SubagentPanelRow[] }>({ rows: [] })
  let list: HTMLDivElement | undefined

  const root = createMemo(() => data.session.root(props.sessionID))
  const open = () => saved.open ?? !narrow()

  const sessions = createMemo(() =>
    data.session.family(root()).flatMap((id) => {
      const info = id === root() ? undefined : data.session.get(id)

      return info?.parentID ? [{ ...info, parentID: info.parentID }] : []
    }),
  )

  const jobs = createMemo(
    () => new Map(data.job.list(root()).flatMap((job) => (job.kind === "subagent" ? [[job.childSessionID, job]] : []))),
  )

  // One that failed or was stopped stays for a moment, so its end is seen.
  const listed = createMemo(() =>
    sessions().filter((info) => {
      const status = props.statusOf(info.id)

      if (!subagentFinished(status)) return true
      if (status !== "failed" && status !== "interrupted") return false
      const ended = info.time.idle ?? info.time.updated

      return dismissed[info.id] !== ended && now() - ended < SUBAGENT_LINGER_MS
    }),
  )

  const visible = () => settings.general.backgroundActivity() !== "off" && listed().length > 0

  const around = createMemo(() => {
    const shown = new Set(listed().map((info) => info.id))
    const infos = new Map(sessions().map((info) => [info.id, info]))
    const above = new Set<string>()
    let id: string | undefined = props.sessionID

    // The open one and those above it show whatever their status.
    while (id && infos.has(id) && !above.has(id)) {
      above.add(id)
      shown.add(id)
      id = infos.get(id)?.parentID
    }

    return subagentPanelRows({
      root: root(),
      current: props.sessionID,
      nodes: sessions().flatMap((info) =>
        shown.has(info.id)
          ? [{ id: info.id, parentID: info.parentID, created: info.time.created, status: props.statusOf(info.id) }]
          : [],
      ),
    })
  })

  // Keyed by session, so a row stays mounted, and keeps the focus, while its status and count change.
  createEffect(() => setView("rows", reconcile([...around().rows], { key: "id" })))

  const counts = createMemo(() => subagentPanelCounts(sessions().map((info) => props.statusOf(info.id))))

  createEffect(() => {
    if (!visible()) return

    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    onCleanup(() => clearInterval(timer))
  })

  createEffect(() => {
    if (!confirming()) return

    const timer = setTimeout(() => setConfirming(false), CONFIRM_MS)
    onCleanup(() => clearTimeout(timer))
  })

  createEffect(
    on(
      () => [props.sessionID, open(), visible(), view.rows.length] as const,
      ([sessionID]) => {
        setFocused(undefined)
        list?.querySelector(`[data-subagent="${CSS.escape(sessionID)}"]`)?.scrollIntoView({ block: "nearest" })
      },
    ),
  )

  const name = (sessionID: string) =>
    sessionID === root()
      ? language.t("multicode.subagent.main")
      : sessionTitle(data.session.get(sessionID)?.title) || language.t("session.tab.session")

  const elapsed = (sessionID: string) => {
    const status = props.statusOf(sessionID)
    const started = jobs().get(sessionID)?.time.started ?? data.session.get(sessionID)?.time.busy

    if (subagentFinished(status) || status === "queued" || started === undefined) return

    return formatElapsed(now() - started, language.t)
  }

  const stop = async (sessionID: string) => {
    if (stopping[sessionID]) return
    setStopping(sessionID, true)

    // Cancelling its job also stops everything below it, and drops one that has yet to start.
    await (
      jobs().has(sessionID)
        ? server.ctx.sdk.api.experimental.job.cancel({ id: sessionID })
        : server.ctx.sdk.api.session.interrupt({ sessionID })
    ).catch((error) =>
      showToast({
        title: language.t("common.requestFailed"),
        description: errorMessage(error, language.t("common.requestFailed")),
      }),
    )
    setStopping(sessionID, undefined)
  }

  const remove = (sessionID: string) => {
    if (!subagentFinished(props.statusOf(sessionID))) return void stop(sessionID)
    const time = data.session.get(sessionID)?.time

    setDismissed(sessionID, time?.idle ?? time?.updated)
  }

  const stopAll = () => {
    if (!confirming()) return setConfirming(true)
    setConfirming(false)
    sessions()
      .filter((info) => info.parentID === root() && !subagentFinished(props.statusOf(info.id)))
      .forEach((info) => void stop(info.id))
  }

  const move = (step: number) => {
    const buttons = [...(list?.querySelectorAll<HTMLElement>("[data-subagent-open]") ?? [])]
    const index = buttons.findIndex((button) => button === document.activeElement)

    buttons[Math.min(buttons.length - 1, Math.max(0, index + step))]?.focus()
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return

    if (event.key === "Escape") {
      event.preventDefault()

      return props.onLeave()
    }

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()

      return move(event.key === "ArrowDown" ? 1 : -1)
    }

    if (event.key !== "Delete" && event.key !== "Backspace") return
    const id = document.activeElement?.closest("[data-subagent]")?.getAttribute("data-subagent")

    if (!id || id === root()) return
    event.preventDefault()
    remove(id)
  }

  const openRow = (sessionID: string) => {
    if (sessionID !== props.sessionID) props.onOpen(sessionID)
  }

  const Name = (item: { id: string; label: string; class?: string }) => (
    <button
      type="button"
      data-subagent-open
      // One stop for Tab; the arrows move between the rows.
      tabIndex={(focused() ?? props.sessionID) === item.id ? 0 : -1}
      aria-current={item.id === props.sessionID ? "page" : undefined}
      class={`min-w-0 truncate rounded-sm text-start outline-offset-[-2px] ${item.class ?? ""}`}
      classList={{ "text-v2-text-text-base": item.id === props.sessionID }}
      onFocus={() => setFocused(item.id)}
      onClick={(event) => {
        event.stopPropagation()
        openRow(item.id)
      }}
    >
      {item.label}
    </button>
  )

  const Marker = (item: { id: string }) => (
    <span aria-hidden="true" class="w-3 shrink-0 text-center text-v2-text-text-base">
      {item.id === props.sessionID ? "▸" : ""}
    </span>
  )

  return (
    <Grow when={visible()} fade class="relative z-0">
      <div
        data-component="subagent-panel"
        class="@container mb-2 rounded-xl bg-v2-background-bg-base p-1.5 text-[12px] font-[440] leading-4 tracking-[-0.04px] tabular-nums text-v2-text-text-muted shadow-[inset_0_0_0_0.5px_var(--v2-border-border-base)]"
        on:keydown={onKeyDown}
      >
        <div class="flex h-7 min-w-0 items-center gap-2 pe-0.5">
          <button
            type="button"
            data-slot="subagent-panel-toggle"
            aria-expanded={open()}
            class="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 text-start whitespace-nowrap outline-offset-[-2px]"
            onClick={() => setSaved("open", !open())}
          >
            <Icon name={open() ? "chevron-down" : "chevron-right"} size="small" class="shrink-0" />
            <span class="shrink-0 text-v2-text-text-base">{language.t("session.activity.section.subagents")}</span>
            <Show when={counts().running}>
              {(count) => <span>· {language.t("multicode.subagent.count.running", { count: count() })}</span>}
            </Show>
            <Show when={counts().attention}>
              {(count) => (
                <span>
                  ·{" "}
                  <span class="text-[var(--v2-state-fg-warning)]">
                    {language.t("multicode.subagent.count.attention", { count: count() })}
                  </span>
                </span>
              )}
            </Show>
            <Show when={counts().queued}>
              {(count) => (
                <span class="truncate">· {language.t("multicode.subagent.count.queued", { count: count() })}</span>
              )}
            </Show>
          </button>
          <Show when={open() && counts().unfinished > 0}>
            <Button type="button" variant="ghost-faint" size="small" class="shrink-0" onClick={stopAll}>
              {confirming()
                ? language.t("multicode.subagent.stopAllConfirm", { count: counts().unfinished })
                : language.t("multicode.subagent.stopAll")}
            </Button>
          </Show>
        </div>
        <Show when={open()}>
          <div ref={list}>
            <div data-subagent={root()} class="flex h-7 min-w-0 items-center gap-1.5 px-1.5">
              <Marker id={root()} />
              <Name id={root()} label={name(root())} class="shrink-0" />
              <For each={around().path.filter((id) => id !== root())}>
                {(id) => (
                  <>
                    <span aria-hidden="true">›</span>
                    <Name id={id} label={name(id)} />
                  </>
                )}
              </For>
            </div>
            {/* Six 28px rows. */}
            <div data-slot="subagent-panel-rows" class="max-h-[168px] overflow-y-auto">
              <For each={view.rows}>
                {(row) => {
                  const status = () => props.statusOf(row.id)

                  return (
                    <div
                      data-subagent={row.id}
                      class="group/subagent flex h-7 min-w-0 items-center gap-1.5 rounded-md px-1.5 hover:bg-v2-overlay-simple-overlay-hover"
                      style={{ "padding-inline-start": `${6 + row.depth * 16}px` }}
                      onClick={() => openRow(row.id)}
                    >
                      <Marker id={row.id} />
                      <span class="flex size-4 shrink-0 items-center justify-center text-v2-icon-icon-faint">
                        <SubagentStatusIcon status={status()} />
                      </span>
                      <div class="flex min-w-0 flex-1 items-center gap-1">
                        <Name id={row.id} label={name(row.id)} />
                        <Show when={row.more > 0}>
                          <span class="shrink-0 text-v2-text-text-faint">(+{row.more})</span>
                        </Show>
                      </div>
                      <span class="hidden w-20 shrink-0 truncate text-v2-text-text-faint capitalize @lg:block">
                        {data.session.get(row.id)?.agent}
                      </span>
                      <Show when={status()}>
                        {(value) => (
                          <span
                            class="shrink-0 truncate @lg:w-36"
                            classList={{
                              "text-[var(--v2-state-fg-warning)]":
                                value() === "attention" || value() === "attentionBelow",
                            }}
                          >
                            {language.t(subagentStatusKey(value()))}
                          </span>
                        )}
                      </Show>
                      <span class="hidden w-16 shrink-0 text-end text-v2-text-text-faint @lg:block">
                        {elapsed(row.id)}
                      </span>
                      <IconButton
                        type="button"
                        size="small"
                        variant="ghost-muted"
                        tabIndex={-1}
                        class="opacity-0 group-hover/subagent:opacity-100 group-focus-within/subagent:opacity-100 [@media(hover:none)]:opacity-100"
                        icon={stopping[row.id] ? <Loader /> : <Icon name="close" />}
                        aria-disabled={stopping[row.id]}
                        aria-label={language.t(
                          subagentFinished(status()) ? "multicode.subagent.remove" : "session.running.stop.subagent",
                        )}
                        onClick={(event) => {
                          event.stopPropagation()
                          remove(row.id)
                        }}
                      />
                    </div>
                  )
                }}
              </For>
            </div>
          </div>
        </Show>
      </div>
    </Grow>
  )
}
