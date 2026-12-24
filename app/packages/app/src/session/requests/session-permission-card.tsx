import { Option, Schema } from "effect"
import { createMemo, createUniqueId, For, Show } from "solid-js"
import type { PermissionRequest } from "@opencode/client/promise"
import { Button } from "@opencode/ui/button"
import { DockPrompt } from "@opencode/session-ui/dock-prompt"
import { Icon } from "@opencode/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"
import { summarizePermission } from "./permission-summary"

const decodeToolInput = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown))

const isString = Schema.is(Schema.String)

/**
 * MoruDesk: a permission request as a question at the end of the conversation: what is about to happen in plain words,
 * then the choices. Whatever the plain words leave out is on screen too; the rest is one click away.
 */
export function SessionPermissionCard(props: {
  request: PermissionRequest
  responding: boolean
  /** The composer is on screen, so the user can also type the answer there. */
  answerable: boolean
  /** The subagent that asks, when it is not the session on screen. */
  requester?: { title: string; open: () => void }
  onDecide: (response: "once" | "always" | "reject") => void
}) {
  const language = useLanguage()
  const titleID = createUniqueId()
  const summary = createMemo(() => summarizePermission(props.request))

  // Each browser action has its own sentence; other actions are described by the title.
  const browserAction = () => {
    if (summary().kind !== "browser") return ""
    const key = `settings.permissions.tool.${props.request.action}.description`
    // SAFETY: an action without a curated description returns the key itself, which the check below detects.
    const value = language.t(key as Parameters<typeof language.t>[0])

    return value === key ? props.request.action : value
  }

  const input = createMemo(() =>
    Option.match(decodeToolInput(props.request.metadata?.input), {
      onNone: () => [],
      onSome: (value) =>
        Object.entries(value).map(([key, item]) => `${key}: ${isString(item) ? item : JSON.stringify(item)}`),
    }),
  )

  const technical = () => [...summary().technical, ...input()]

  // Deleting that the user did not ask for (core/src/permission/deletion.ts).
  const unasked = () => Array.isArray(props.request.metadata?.deleting) && props.request.metadata.deleting.length > 0

  const saves = () => props.request.save ?? []

  const code = (lines: readonly string[]) => (
    // Scrolls rather than truncates: the user approves these, so all of them must be reachable.
    <div data-slot="permission-patterns" data-scrollable>
      <For each={lines}>{(line) => <code class="text-text-base whitespace-pre-wrap break-all">{line}</code>}</For>
    </div>
  )

  return (
    <div role="group" aria-labelledby={titleID}>
      <DockPrompt
        kind="permission"
        header={
          <div data-slot="permission-row" data-variant="header">
            <span data-slot="permission-icon">
              <Icon name="warning" size="normal" />
            </span>
            <div id={titleID} role="status" data-slot="permission-header-title">
              {language.t(`multicode.permission.title.${summary().kind}`)}
            </div>
          </div>
        }
        footer={
          <>
            <div data-slot="permission-answer-hint">
              <Show when={props.answerable}>{language.t("multicode.permission.typed")}</Show>
            </div>
            <div data-slot="permission-footer-actions">
              <Button
                variant="ghost"
                size="normal"
                onClick={() => props.onDecide("reject")}
                disabled={props.responding}
              >
                {language.t("ui.permission.deny")}
              </Button>
              <Show when={saves().length > 0}>
                <Button
                  variant="neutral"
                  size="normal"
                  onClick={() => props.onDecide("always")}
                  disabled={props.responding}
                >
                  {language.t("ui.permission.allowAlways")}
                </Button>
              </Show>
              <Button variant="submit" size="normal" onClick={() => props.onDecide("once")} disabled={props.responding}>
                {language.t("ui.permission.allowOnce")}
              </Button>
            </div>
          </>
        }
      >
        <div data-slot="permission-details">
          <Show when={props.requester}>
            {(requester) => (
              <div data-slot="permission-requester">
                <span>{language.t("multicode.permission.requester", { title: requester().title })}</span>
                <Button variant="ghost" size="small" onClick={() => requester().open()}>
                  {language.t("multicode.permission.open")}
                </Button>
              </div>
            )}
          </Show>

          <div data-slot="permission-hint">
            {browserAction() || language.t(`multicode.permission.about.${summary().kind}`)}
          </div>

          <Show when={summary().kind === "browser"}>
            <div data-slot="permission-hint">{language.t("multicode.permission.browse")}</div>
          </Show>

          <Show when={unasked()}>
            <div data-slot="permission-hint" class="text-text-strong">
              {language.t("multicode.permission.deleting")}
            </div>
          </Show>

          <Show when={props.request.message}>{(message) => <div data-slot="permission-hint">{message()}</div>}</Show>

          <Show when={summary().targets.length > 0}>{code(summary().targets)}</Show>

          <Show when={technical().length > 0}>
            <Show when={unasked() && summary().targets.length > 0}>
              <div data-slot="permission-hint">{language.t("multicode.permission.runs")}</div>
            </Show>
            {code(technical())}
          </Show>

          <Show when={saves().length > 0}>
            <details data-slot="permission-more">
              <summary>{language.t("multicode.permission.more")}</summary>
              <div data-slot="permission-hint">{language.t("multicode.permission.saves")}</div>
              {code(saves().map((item) => (item === "*" ? language.t("multicode.permission.savesAll") : item)))}
            </details>
          </Show>
        </div>
      </DockPrompt>
    </div>
  )
}
