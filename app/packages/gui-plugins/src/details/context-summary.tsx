// MultiCode: the session's context usage at the top of the session info tab, so one header button answers both
// "how full is this session" and "what is it connected to", as in Claude Code. The context plugin's side panel
// (every statistic, raw messages, export) stays, opened from here.
import { createMemo, For, Show } from "solid-js"
import { ProgressCircle } from "@opencode/ui/progress-circle"
import { useI18n } from "@opencode/ui/context/i18n"
import { lastAssistantWithUsage } from "@opencode/client/solid"
import { usePlugin, type MountedSession } from "@opencode/plugin/gui"
import { catalogModel, syncCatalog } from "../context/catalog"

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

  return {
    catalog,
    info,
    messages,
    context,
    spent,
    showCost,
    short,
    cost: () => new Intl.NumberFormat(i18n.locale(), { style: "currency", currency: "USD" }).format(spent()),
  }
}

export type ContextUsage = ReturnType<typeof createContextUsage>

/** The header trigger's content: the usage ring and the token count. */
export function ContextTrigger(props: { usage: ContextUsage }) {
  return (
    <span class="session-context-trigger">
      <ProgressCircle appearance="compact" size={16} percentage={props.usage.context()?.usage ?? 0} />
      <Show when={props.usage.context()}>{(context) => <span>{props.usage.short(context().total)}</span>}</Show>
    </span>
  )
}

/** The popover's first card: usage at a glance, the breakdown folded, and a way to the full context panel. */
export function ContextSummary(props: { session: MountedSession; usage: ContextUsage; onClose?: () => void }) {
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
        <Show when={props.usage.context()?.usage != null}>
          <span class="session-context-percent">{props.usage.context()?.usage}%</span>
        </Show>
      </h2>
      <div class="session-context-body">
        <Show
          when={props.usage.context()}
          fallback={<div class="session-context-line session-context-muted">{ctx.t("context.empty")}</div>}
        >
          {(context) => (
            <>
              <div
                class="session-context-bar"
                role="meter"
                aria-label={ctx.t("context.title")}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={context().usage ?? 0}
              >
                <div class="session-context-fill" style={{ width: `${context().usage ?? 0}%` }} />
              </div>
              <div class="session-context-line">
                <span class="session-context-strong">
                  {context().limit
                    ? ctx.t("context.tokens", {
                        used: props.usage.short(context().total),
                        limit: props.usage.short(context().limit!),
                      })
                    : ctx.t("context.tokensOnly", { used: props.usage.short(context().total) })}
                </span>
                <span class="session-context-muted session-context-model" title={context().model}>
                  {context().model}
                </span>
              </div>
              <Show when={props.usage.showCost()}>
                <div class="session-context-line">
                  <span class="session-context-muted">{ctx.t("context.cost")}</span>
                  <span class="session-context-strong">{props.usage.cost()}</span>
                </div>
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
