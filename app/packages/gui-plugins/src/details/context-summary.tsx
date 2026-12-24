// MultiCode: the session's context usage at the top of the session info tab, so one header button answers both
// "how full is this session" and "what is it connected to", as in Claude Code. The context plugin's side panel
// (every statistic, raw messages, export) stays, opened from here.
import { createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { debounce } from "@solid-primitives/scheduled"
import { Icon } from "@opencode/ui/icon"
import { Menu } from "@opencode/ui/menu"
import { showToast } from "@opencode/ui/toast"
import { Tooltip } from "@opencode/ui/tooltip"
import { useI18n } from "@opencode/ui/context/i18n"
import { lastAssistantWithUsage } from "@opencode/client/solid"
import { createKeyed, createLatest, usePlugin, type MountedSession } from "@opencode/plugin/gui"
import { catalogModel, syncCatalog } from "../context/catalog"
import {
  COMPACTION_STARTS,
  compactionStart,
  contextBreakdown,
  type ContextPart,
  type ContextPartItem,
} from "./context-breakdown"

/** The context plugin's side panel, by `<plugin id>:<panel id>`. */
const CONTEXT_PANEL = "context:main"

/** Usage of one session: the last assistant message's tokens against its model's context window, as the TUI shows. */
export function createContextUsage(session: () => MountedSession, active: () => boolean) {
  const i18n = useI18n()
  const catalog = syncCatalog(session, active)

  const data = () => session().server.data
  const info = createMemo(() => (session().id ? data().session.get(session().id) : undefined))
  const messages = createMemo(() => (session().id ? data().session.message.list(session().id) : []))

  const context = createMemo(() => {
    const message = lastAssistantWithUsage(messages(), info()?.revert?.messageID)

    if (!message) return
    const entry = catalogModel(session(), message.model)
    const tokens = message.tokens
    const total = tokens.input + tokens.output + tokens.reasoning + tokens.cache.read + tokens.cache.write
    const limit = entry?.model?.limit.context

    return {
      message,
      tokens,
      total,
      limit,
      model: entry?.model?.name ?? message.model.id,
      usage: limit ? Math.min(100, Math.round((total / limit) * 100)) : null,
    }
  })

  // A root session's cost includes its subagents. Free models (and the gateway's local ones) hide a $0.00 cost.
  const spent = createMemo(() => (session().id ? data().session.cost(session().id) : 0))

  const showCost = createMemo(() => {
    if (spent() > 0) return true
    const ref = info()?.model ?? messages().findLast((item) => item.type === "assistant")?.model

    if (!ref || ref.providerID === "opencode-go") return false
    const model = catalogModel(session(), ref)?.model

    return !!model?.cost.some(
      (cost) => cost.input > 0 || cost.output > 0 || cost.cache.read > 0 || cost.cache.write > 0,
    )
  })

  const compact = createMemo(
    () => new Intl.NumberFormat(i18n.locale(), { notation: "compact", maximumFractionDigits: 1 }),
  )

  const short = (value: number) => compact().format(value).toLocaleLowerCase(i18n.locale())

  const share = createMemo(
    () =>
      new Intl.NumberFormat(i18n.locale(), {
        style: "percent",
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
  )

  return {
    catalog,
    info,
    messages,
    context,
    spent,
    showCost,
    short,
    /** `value` as a share of the model's window, such as "7.7%"; undefined while the window is unknown. */
    share: (value: number) => {
      const limit = context()?.limit

      return limit ? share().format(value / limit) : undefined
    },
    cost: () => new Intl.NumberFormat(i18n.locale(), { style: "currency", currency: "USD" }).format(spent()),
  }
}

export type ContextUsage = ReturnType<typeof createContextUsage>

/** The header trigger's content: a list icon and the token count. */
export function ContextTrigger(props: { usage: ContextUsage }) {
  return (
    <span class="session-context-trigger">
      <Icon name="bullet-list" />
      <Show when={props.usage.context()}>{(context) => <span>{props.usage.short(context().total)}</span>}</Show>
    </span>
  )
}

/** How many of a part's items its tooltip lists. */
const TOOLTIP_ITEMS = 12

/** What the server announces when the window, the prompt, the tools or the compaction setting can differ. */
const REFRESH_EVENTS = [
  "config.updated",
  "model.updated",
  "mcp.status.changed",
  "plugin.updated",
  "skill.updated",
] as const

/**
 * What fills the context and where automatic compaction starts, from the server. Loads while the card shows, again
 * after each step the model finishes, and after a `REFRESH_EVENTS` event.
 */
function createContextDetails(session: () => MountedSession, usage: ContextUsage, shown: () => boolean) {
  const [version, setVersion] = createSignal(0)
  const reload = () => setVersion((value) => value + 1)

  // A folder the server just opened loads its models, tools and skills after it first answers, so what it counted
  // before then is counted again. The events come in bursts.
  createKeyed(
    () => session().server.data,
    (data) => {
      const settled = debounce(reload, 300)

      onCleanup(() => settled.clear())
      REFRESH_EVENTS.forEach((type) =>
        onCleanup(
          data.on(type, (event) => {
            if (!event.location || event.location.directory === session().directory) settled()
          }),
        ),
      )
    },
  )

  // The same key while nothing that changes the answer did, so a render does not load again.
  const key = createMemo(
    () => {
      const context = usage.context()

      if (!shown() || !context) return
      const current = session()

      return {
        sessionID: current.id,
        directory: current.directory,
        data: current.server.data,
        messageID: context.message.id,
        total: context.total,
        version: version(),
      }
    },
    undefined,
    {
      equals: (previous, next) =>
        previous?.sessionID === next?.sessionID &&
        previous?.directory === next?.directory &&
        previous?.data === next?.data &&
        previous?.messageID === next?.messageID &&
        previous?.total === next?.total &&
        previous?.version === next?.version,
    },
  )

  const loaded = createLatest(key, async (target, signal) => {
    const client = session().server.client

    const [info, entries] = await Promise.all([
      client.experimental.session.contextUsage({ sessionID: target.sessionID }, { signal }),
      client.config.get({ location: { directory: target.directory } }, { signal }),
    ])

    // The last document that sets a field wins, as on the server.
    const settings = entries.flatMap((entry) =>
      entry.type === "document" && entry.info.compaction ? [entry.info.compaction] : [],
    )

    return {
      sessionID: target.sessionID,
      info,
      auto: settings.findLast((item) => item.auto !== undefined)?.auto !== false,
      buffer: settings.findLast((item) => item.buffer !== undefined)?.buffer,
    }
  })

  return {
    reload,
    failed: () => loaded.error !== undefined,
    // Another session's parts never show while this one's load.
    current: createMemo(() => (loaded.latest?.sessionID === session().id ? loaded.latest : undefined)),
  }
}

type ContextDetails = ReturnType<typeof createContextDetails>

/** The session info column's first section: what fills the context, part by part, and a way to the full context panel. */
export function ContextSummary(props: {
  session: MountedSession
  usage: ContextUsage
  shown: boolean
  onClose?: () => void
}) {
  const ctx = usePlugin()
  const i18n = useI18n()
  const number = (value: number | undefined) => (value === undefined ? "—" : value.toLocaleString(i18n.locale()))

  const time = (value: number | undefined) =>
    value
      ? new Intl.DateTimeFormat(i18n.locale(), {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        }).format(value)
      : "—"

  const details = createContextDetails(
    () => props.session,
    props.usage,
    () => props.shown,
  )

  const parts = createMemo(() => {
    const context = props.usage.context()
    const current = details.current()

    if (!context || !current) return []
    const servers = props.session.server.data.location.mcp.server.list({ directory: props.session.directory })

    return contextBreakdown(current.info, context.total, servers?.map((server) => server.name) ?? [])
  })

  /** The tokens automatic compaction keeps free; undefined when it is off or the window is unknown. */
  const reserve = () => {
    const limit = props.usage.context()?.limit
    const trigger = details.current()?.auto ? details.current()?.info.window.compactionTrigger : undefined

    return limit && trigger ? Math.max(0, limit - trigger) : undefined
  }

  const counts = createMemo(() => {
    const all = props.usage.messages()

    return {
      user: all.filter((message) => message.type === "user").length,
      assistant: all.filter((message) => message.type === "assistant").length,
    }
  })

  const rows = () => {
    const context = props.usage.context()

    return [
      [ctx.t("context.model"), context?.model ?? "—"],
      ...(props.usage.showCost() ? [[ctx.t("context.cost"), props.usage.cost()] as const] : []),
      [ctx.t("context.input"), number(context?.tokens.input)],
      [ctx.t("context.output"), number(context?.tokens.output)],
      [ctx.t("context.reasoning"), number(context?.tokens.reasoning)],
      [ctx.t("context.cache"), `${number(context?.tokens.cache.read)} / ${number(context?.tokens.cache.write)}`],
      [ctx.t("context.messages"), `${counts().user} / ${counts().assistant}`],
      [ctx.t("context.created"), time(props.usage.info()?.time.created)],
      [ctx.t("context.lastActivity"), time(context?.message.time.created)],
    ] as const
  }

  const openPanel = () => {
    props.usage.catalog.retry()
    ctx.layout.open(CONTEXT_PANEL, props.session)
    props.onClose?.()
  }

  return (
    <section class="session-summary-card session-context-card" data-section="context">
      <h2 class="session-summary-row session-summary-heading">
        <span class="session-summary-label">{ctx.t("context.title")}</span>
      </h2>
      <div class="session-context-body">
        <Show
          when={props.usage.context()}
          fallback={<div class="session-context-line session-context-muted">{ctx.t("context.empty")}</div>}
        >
          {(context) => (
            <>
              <div class="session-context-line session-context-headline">
                <Show
                  when={context().limit}
                  fallback={
                    <span class="session-context-strong">
                      {ctx.t("context.tokensOnly", { used: props.usage.short(context().total) })}
                    </span>
                  }
                >
                  {(limit) => (
                    <>
                      <span class="session-context-strong">
                        {ctx.t("context.used", { percent: `${context().usage ?? 0}%` })}
                      </span>
                      <span class="session-context-muted session-context-end">
                        {props.usage.short(context().total)} / {props.usage.short(limit())}
                      </span>
                    </>
                  )}
                </Show>
              </div>
              <ContextBar
                parts={parts()}
                total={context().total}
                limit={context().limit}
                reserve={reserve()}
                usage={context().usage ?? 0}
              />
              <CompactionSetting session={props.session} usage={props.usage} details={details} />
              <Show when={parts().length > 0}>
                <ul class="session-context-parts">
                  <For each={parts()}>{(part) => <ContextPartRow part={part} usage={props.usage} />}</For>
                  <Show when={reserve()}>
                    {(tokens) => (
                      <li class="session-context-part" data-part="reserve">
                        <span class="session-context-swatch" />
                        <span class="session-context-name">{ctx.t("context.part.reserve")}</span>
                        <span class="session-context-muted">{props.usage.short(tokens())}</span>
                        <span class="session-context-share">{props.usage.share(tokens())}</span>
                      </li>
                    )}
                  </Show>
                </ul>
              </Show>
              <Show when={details.failed() && parts().length === 0}>
                <div class="session-context-line session-context-muted">{ctx.t("context.partsFailed")}</div>
              </Show>
            </>
          )}
        </Show>
        <details class="session-context-more">
          <summary>{ctx.t("context.more")}</summary>
          <dl class="session-context-grid">
            <For each={rows()}>
              {([label, value]) => (
                <>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </>
              )}
            </For>
          </dl>
        </details>
      </div>
      <button type="button" class="session-summary-row session-context-open" onClick={openPanel}>
        <span class="session-summary-label">{ctx.t("context.open")}</span>
      </button>
    </section>
  )
}

/** The parts side by side, then what automatic compaction keeps free. Without a known window the parts fill the bar. */
function ContextBar(props: {
  parts: readonly ContextPart[]
  total: number
  limit: number | undefined
  reserve: number | undefined
  usage: number
}) {
  const ctx = usePlugin()
  const width = (tokens: number) => `${(tokens / Math.max(1, props.limit ?? props.total)) * 100}%`

  return (
    <div
      class="session-context-bar"
      role="meter"
      aria-label={ctx.t("context.title")}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={props.usage}
    >
      <Show
        when={props.parts.length > 0}
        fallback={
          <Show when={props.limit}>
            <div class="session-context-segment" data-part="memory" style={{ width: width(props.total) }} />
          </Show>
        }
      >
        <For each={props.parts}>
          {(part) => <div class="session-context-segment" data-part={part.id} style={{ width: width(part.tokens) }} />}
        </For>
        <Show when={props.reserve}>
          {(tokens) => <div class="session-context-segment" data-part="reserve" style={{ width: width(tokens()) }} />}
        </Show>
      </Show>
    </div>
  )
}

/** One part's row. A part made of named items lists them in a tooltip, marked by a dotted underline. */
function ContextPartRow(props: { part: ContextPart; usage: ContextUsage }) {
  const ctx = usePlugin()
  const label = () => ctx.t(`context.part.${props.part.id}`)

  return (
    <li class="session-context-part" data-part={props.part.id}>
      <span class="session-context-swatch" />
      <span class="session-context-name">
        <Show when={props.part.items.length > 0} fallback={label()}>
          <Tooltip
            placement="left"
            triggerTabIndex={0}
            value={<ContextPartItems items={props.part.items} usage={props.usage} />}
          >
            <span class="session-context-detailed">{label()}</span>
          </Tooltip>
        </Show>
      </span>
      <span class="session-context-muted">{props.usage.short(props.part.tokens)}</span>
      <span class="session-context-share">{props.usage.share(props.part.tokens)}</span>
    </li>
  )
}

function ContextPartItems(props: { items: readonly ContextPartItem[]; usage: ContextUsage }) {
  const ctx = usePlugin()

  return (
    <span class="session-context-items">
      <For each={props.items.slice(0, TOOLTIP_ITEMS)}>
        {(item) => (
          <>
            <span class="session-context-item">{item.label}</span>
            <span>{props.usage.short(item.tokens)}</span>
          </>
        )}
      </For>
      <Show when={props.items.length > TOOLTIP_ITEMS}>
        <span>{ctx.t("context.moreItems", { count: String(props.items.length - TOOLTIP_ITEMS) })}</span>
      </Show>
    </span>
  )
}

const AUTOMATIC = "automatic"

/** Where automatic compaction starts, and a menu to change it for every session. */
function CompactionSetting(props: { session: MountedSession; usage: ContextUsage; details: ContextDetails }) {
  const ctx = usePlugin()
  const [saving, setSaving] = createSignal(false)
  const start = () => compactionStart(props.details.current()?.buffer)
  const trigger = () => props.details.current()?.info.window.compactionTrigger

  const chosen = () => {
    if (props.details.current()?.buffer === undefined) return AUTOMATIC

    return String(start() ?? "")
  }

  const label = (tokens: number) => {
    const at = props.usage.short(tokens)

    if (chosen() === AUTOMATIC) return ctx.t("context.compaction.automaticAt", { tokens: at })
    const share = start()

    return share === undefined ? at : `${share}% (${at})`
  }

  const choose = (value: string) => {
    if (saving() || value === chosen()) return
    const buffer = value === AUTOMATIC ? null : `${100 - Number(value)}%`
    setSaving(true)
    void Promise.try(() =>
      props.session.server.client.experimental.config.update({ compaction: { buffer } }, { signal: ctx.signal }),
    )
      .then(
        () => props.details.reload(),
        (cause: unknown) => {
          if (ctx.signal.aborted) return
          showToast({
            variant: "error",
            title: ctx.t("context.compaction.failed"),
            description: cause instanceof Error ? cause.message : undefined,
          })
        },
      )
      .finally(() => setSaving(false))
  }

  return (
    <Show when={props.details.current()}>
      {(current) => (
        <Show when={trigger()}>
          {(tokens) => (
            <div class="session-context-compaction">
              <div class="session-context-line">
                <span class="session-context-strong">{ctx.t("context.compaction.title")}</span>
                <Show
                  when={current().auto}
                  fallback={
                    <span class="session-context-muted session-context-end">{ctx.t("context.compaction.off")}</span>
                  }
                >
                  <Menu placement="bottom-end" gutter={4} modal={false}>
                    <Menu.Trigger
                      as="button"
                      type="button"
                      class="session-context-select"
                      disabled={saving()}
                      aria-label={ctx.t("context.compaction.title")}
                    >
                      <span>{label(tokens())}</span>
                      <Icon name="chevron-down" />
                    </Menu.Trigger>
                    <Menu.Portal>
                      <Menu.Content>
                        <Menu.RadioGroup value={chosen()} onChange={choose}>
                          <Menu.RadioItem value={AUTOMATIC}>{ctx.t("context.compaction.automatic")}</Menu.RadioItem>
                          <For each={COMPACTION_STARTS}>
                            {(share) => (
                              <Menu.RadioItem value={String(share)}>
                                {`${share}% (${props.usage.short((current().info.window.limit * share) / 100)})`}
                              </Menu.RadioItem>
                            )}
                          </For>
                        </Menu.RadioGroup>
                      </Menu.Content>
                    </Menu.Portal>
                  </Menu>
                </Show>
              </div>
              <Show when={current().auto}>
                <p class="session-context-hint">{ctx.t("context.compaction.hint")}</p>
              </Show>
            </div>
          )}
        </Show>
      )}
    </Show>
  )
}
