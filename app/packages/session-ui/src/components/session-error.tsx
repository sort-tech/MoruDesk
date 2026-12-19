import { createMemo, Show } from "solid-js"
import { Card } from "@opencode/ui/card"
import { Icon } from "@opencode/ui/icon"
import { Button } from "@opencode/ui/button"
import type { SessionProblemHelp } from "../actions"
import { LinkedText } from "./linked-text"

export function SessionErrorMessage(props: { message: string; links?: boolean }) {
  const content = createMemo(() => {
    // Only a colon before the first URL ends a title, so a scheme or port never splits a URL.
    const url = props.message.search(/https?:\/\//)
    const separator = props.message.slice(0, url === -1 ? undefined : url).indexOf(":")

    if (separator === -1) return { detail: props.message }

    return {
      title: props.message.slice(0, separator + 1),
      detail: props.message.slice(separator + 1),
    }
  })

  return (
    <>
      <Show when={content().title}>{(title) => <strong class="font-[530]">{title()}</strong>}</Show>
      <Show when={props.links} fallback={content().detail}>
        <LinkedText text={content().detail} />
      </Show>
    </>
  )
}

/** MoruDesk: the button that leads to the fix, under the error it belongs to. */
export function SessionProblemAction(props: { help?: SessionProblemHelp }) {
  return (
    <Show when={props.help?.action}>
      {(action) => (
        <div class="pt-2 pb-1">
          <Button
            type="button"
            variant="neutral"
            size="small"
            data-action="session-problem-fix"
            style={{
              "background-color": "light-dark(#B45309, #E68A3E)",
              "border-color": "light-dark(#B45309, #E68A3E)",
              color: "light-dark(#FFFFFF, #141C25)",
            }}
            onClick={() => action().run()}
          >
            {action().label}
          </Button>
        </div>
      )}
    </Show>
  )
}

export function SessionError(props: { message: string; help?: SessionProblemHelp }) {
  return (
    <Card variant="error" class="error-card" data-kind="session-error-card">
      <div class="flex w-full min-w-0 items-start gap-2">
        <Icon name="outline-hexagonal-warning" class="shrink-0 text-v2-state-fg-danger" />
        <div class="min-w-0">
          <Show when={props.help} fallback={<SessionErrorMessage message={props.message} links />}>
            {(help) => (
              <>
                <strong class="font-[530]">{help().title}</strong> {help().hint}
                <div class="mt-1 text-[12px] text-v2-text-text-faint">
                  <LinkedText text={props.message} />
                </div>
              </>
            )}
          </Show>
          <SessionProblemAction help={props.help} />
        </div>
      </div>
    </Card>
  )
}
