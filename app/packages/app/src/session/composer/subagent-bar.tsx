import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { Keybind } from "@opencode/ui/keybind"
import { Slash } from "@opencode/ui/slash"
import { SessionProgressIndicatorV2 } from "@opencode/session-ui/v2/session-progress-indicator-v2"
import { createEffect, createSignal, For, Match, onCleanup, Show, Switch } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { formatKeybind } from "@/shell/commands/command"
import { subagentStatusKey, subagentWorking, type SubagentStatus } from "@/session/subagent-status"
import { formatElapsed } from "./activity-chips"

// One quiet status line on the timeline's own surface, above a subagent's composer: the run's state and duration, the
// agent, model and variant, and the way back. While what the user and the subagent said waits for the parent's next
// turn, a second line says so and lets the parent go on.
export function SubagentBar(props: {
  agent?: string
  model?: { provider?: string; name: string; variant?: string }
  status?: SubagentStatus
  // MoruDesk: absent until its first reply starts, as for one still in the queue.
  started?: number
  ended?: number
  // MoruDesk: the subagent this one was started by. Absent directly below the main session.
  parentTitle?: string
  onBack: () => void
  onContinue?: () => void
}) {
  const language = useLanguage()
  const [now, setNow] = createSignal(Date.now())

  // Only what is known shows, with one separator between neighbours.
  const parts = () => [
    ...(props.status ? (["status"] as const) : []),
    ...(props.status && props.started !== undefined ? (["elapsed"] as const) : []),
    ...(props.agent ? (["agent"] as const) : []),
    ...(props.model ? (["model"] as const) : []),
  ]

  createEffect(() => {
    if (props.ended !== undefined || props.started === undefined) return

    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    onCleanup(() => clearInterval(timer))
  })

  return (
    <>
      {/* The timeline scrolls on underneath, so the line keeps its surface and fades the text passing into it. */}
      <div
        data-component="subagent-bar"
        class="relative flex h-8 w-full min-w-0 items-center gap-2 bg-v2-background-bg-base ps-3 pe-1.5 text-[12px] font-[440] leading-4 tracking-[-0.04px] whitespace-nowrap tabular-nums text-v2-text-text-faint before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-4 before:bg-[linear-gradient(to_top,var(--v2-background-bg-base),transparent)]"
      >
        <Show when={props.status}>
          <span class="flex size-4 shrink-0 items-center justify-center text-v2-icon-icon-faint">
            <SubagentStatusIcon status={props.status} />
          </span>
        </Show>
        <div class="flex min-w-0 flex-1 items-center gap-1.5">
          <For each={parts()}>
            {(part, index) => (
              <>
                <Show when={index() > 0}>
                  <span aria-hidden="true">·</span>
                </Show>
                <Switch>
                  <Match when={part === "status" && props.status}>
                    {(status) => <span class="shrink-0">{language.t(subagentStatusKey(status()))}</span>}
                  </Match>
                  <Match when={part === "elapsed"}>
                    <span class="shrink-0">
                      {formatElapsed((props.ended ?? now()) - (props.started ?? now()), language.t)}
                    </span>
                  </Match>
                  <Match when={part === "agent" && props.agent}>
                    {(agent) => <span class="shrink-0 capitalize">{agent()}</span>}
                  </Match>
                  <Match when={part === "model" && props.model}>
                    {(model) => (
                      <span data-slot="subagent-model" class="flex min-w-0 overflow-hidden">
                        <Show when={model().provider}>
                          <span class="shrink-0">{model().provider}</span>
                          <Slash gap={4} />
                          <span class="sr-only">{" / "}</span>
                        </Show>
                        <span class="truncate">{model().name}</span>
                        {/* Like the message metadata: the variant follows the name, dimmer, with no separator. */}
                        <Show when={model().variant !== "default" && model().variant}>
                          {(variant) => (
                            <>
                              <span class="sr-only"> </span>
                              <span class="ms-1 shrink-0 capitalize opacity-[0.66]">{variant()}</span>
                            </>
                          )}
                        </Show>
                      </span>
                    )}
                  </Match>
                </Switch>
              </>
            )}
          </For>
        </div>
        <Button type="button" variant="ghost-faint" size="small" class="shrink-0 gap-1.5 px-1.5" onClick={props.onBack}>
          <span class="max-w-60 truncate">
            {props.parentTitle
              ? language.t("multicode.subagent.backTo", { title: props.parentTitle })
              : language.t("session.child.backToParent")}
          </span>
          <span class="hidden sm:block">
            <Keybind keys={[formatKeybind("esc", language.t)]} variant="neutral" />
          </span>
        </Button>
      </div>
      <Show when={props.onContinue}>
        {(onContinue) => (
          <div
            data-component="subagent-waiting"
            class="mb-1 flex h-8 w-full min-w-0 items-center gap-2 bg-v2-background-bg-base ps-3 pe-1.5 text-[12px] font-[440] leading-4 tracking-[-0.04px] text-v2-text-text-faint"
          >
            <span class="min-w-0 flex-1 truncate">
              {props.parentTitle
                ? language.t("multicode.subagent.waitingFor", { title: props.parentTitle })
                : language.t("multicode.subagent.waiting")}
            </span>
            <Button type="button" variant="neutral" size="small" class="shrink-0" onClick={() => onContinue()()}>
              <span class="max-w-60 truncate">
                {props.parentTitle
                  ? language.t("multicode.subagent.continueIn", { title: props.parentTitle })
                  : language.t("multicode.subagent.continue")}
              </span>
            </Button>
          </div>
        )}
      </Show>
    </>
  )
}

export function SubagentStatusIcon(props: { status?: SubagentStatus }) {
  return (
    <Switch>
      <Match when={props.status === "attention" || props.status === "attentionBelow"}>
        <Icon name="warning" />
      </Match>
      <Match when={props.status === "queued"}>
        <Icon name="clock" />
      </Match>
      <Match when={subagentWorking(props.status) || props.status === "background"}>
        <SessionProgressIndicatorV2 />
      </Match>
      <Match when={props.status === "succeeded"}>
        <Icon name="check" />
      </Match>
      <Match when={props.status === "failed"}>
        <Icon name="close" />
      </Match>
      <Match when={props.status === "interrupted"}>
        <Icon name="close" />
      </Match>
    </Switch>
  )
}
