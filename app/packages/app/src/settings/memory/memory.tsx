// MoruDesk: the instructions and memories every conversation starts with. The user writes the instructions here, and
// can see, correct and remove what the assistant remembered for them.
import { isConflictError, type ExperimentalMemoryGetOutput } from "@opencode/client/promise"
import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Switch } from "@opencode/ui/switch"
import { TextInput } from "@opencode/ui/text-input"
import { Textarea } from "@opencode/ui/textarea"
import { makeEventListener } from "@solid-primitives/event-listener"
import { Key } from "@solid-primitives/keyed"
import { createEffect, createSignal, on, onCleanup, Show, type JSX } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import { showToast } from "@/shell/notifications/toast"
import "./memory.css"

type Info = ExperimentalMemoryGetOutput
type Entry = Info["groups"][number]["entries"][number]

/** What one line may hold, as for the assistant (core/src/memory.ts). */
const MAX_TEXT = 300

export function SettingsMemory(props: { active: boolean; headerAction?: JSX.Element }) {
  const language = useLanguage()
  const sdk = useServerSDK()
  const [state, setState] = createStore<{ info?: Info; failed: boolean; busy: boolean; base: boolean }>({
    failed: false,
    busy: false,
    base: false,
  })
  // The instructions being written, and the file they started from.
  const [draft, setDraft] = createSignal<{ previous: string; content: string }>()

  let request = 0
  const load = async () => {
    const current = ++request
    const info = await sdk.api.experimental.memory.get().catch(() => undefined)
    if (current !== request) return
    if (info) setState({ info, failed: false })
    else setState("failed", true)
  }

  // Conversations and other programs change these files too.
  createEffect(
    on(
      () => props.active,
      (active) => void (active && load()),
    ),
  )
  makeEventListener(window, "focus", () => void (props.active && load()))
  onCleanup(sdk.event.on("config.updated", () => void (props.active && load())))

  /** Runs one change at a time; afterwards the page shows what the server has, whether or not it worked. */
  const run = async (work: () => Promise<unknown>, conflict: "multicode.memory.gone" | "multicode.memory.changed") => {
    if (state.busy) return false
    setState("busy", true)
    try {
      await work()
      return true
    } catch (error) {
      showToast({
        variant: "error",
        title: language.t("common.requestFailed"),
        description: isConflictError(error)
          ? language.t(conflict)
          : formatServerError(error, language.t, language.t("common.requestFailed")),
      })
      return false
    } finally {
      await load()
      setState("busy", false)
    }
  }

  const change = (input: { directory: string | null; from?: string; to?: string; detail?: string }) =>
    run(() => sdk.api.experimental.memory.change(input), "multicode.memory.gone")

  const remove = async (directory: string | null, entry: Entry) => {
    if (!(await change({ directory, from: entry.text }))) return
    showToast({
      variant: "success",
      title: language.t("multicode.memory.deleted"),
      description: entry.text,
      duration: 10_000,
      actions: [
        {
          label: language.t("multicode.memory.undo"),
          onClick: () => void change({ directory, to: entry.text, detail: entry.detail }),
        },
      ],
    })
  }

  const instructions = () => draft()?.content ?? state.info?.instructions.content ?? ""
  const edited = () => {
    const value = draft()
    return value !== undefined && value.content !== value.previous
  }

  const save = async () => {
    const value = draft()
    if (!value || !edited()) return
    const saved = await run(
      () => sdk.api.experimental.memory.instructions({ previous: value.previous, content: value.content }),
      "multicode.memory.changed",
    )
    if (saved) {
      setDraft(undefined)
      showToast({ variant: "success", title: language.t("multicode.memory.instructions.saved") })
      return
    }
    // Keep what was typed. The toast said the file changed, so saving again is the user's decision to replace it.
    if (state.info) setDraft({ previous: state.info.instructions.content, content: value.content })
  }

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="flex min-w-0 flex-col gap-1">
            <h2 class="settings-tab-title">{language.t("multicode.memory.title")}</h2>
            <span class="text-11-regular text-v2-text-text-muted">{language.t("multicode.memory.description")}</span>
          </div>
          <div class="settings-tab-header-actions">{props.headerAction}</div>
        </div>
      </div>

      <div class="settings-tab-body" data-component="multicode-memory">
        <Show
          when={state.info}
          fallback={
            <Show when={state.failed}>
              <div class="flex flex-col items-start gap-3 text-13-regular text-v2-text-text-muted">
                {language.t("multicode.memory.failed")}
                <Button variant="neutral" onClick={() => void load()}>
                  {language.t("common.retry")}
                </Button>
              </div>
            </Show>
          }
        >
          {(info) => (
            <>
              <section class="settings-section" id="settings-memory-instructions">
                <div class="flex flex-col gap-1">
                  <h3 class="settings-section-title">{language.t("multicode.memory.instructions.title")}</h3>
                  <span class="text-12-regular text-v2-text-text-muted">
                    {language.t("multicode.memory.instructions.description")}
                  </span>
                </div>
                <Textarea
                  data-action="memory-instructions"
                  class="multicode-memory-instructions"
                  aria-label={language.t("multicode.memory.instructions.title")}
                  placeholder={language.t("multicode.memory.instructions.placeholder")}
                  rows={8}
                  value={instructions()}
                  readOnly={state.busy}
                  onInput={(event) =>
                    setDraft({
                      previous: draft()?.previous ?? info().instructions.content,
                      content: event.currentTarget.value,
                    })
                  }
                />
                <Show when={edited()}>
                  <div class="flex items-center gap-2">
                    <Button variant="contrast" disabled={state.busy} onClick={() => void save()}>
                      {language.t("common.save")}
                    </Button>
                    <Button variant="ghost-muted" disabled={state.busy} onClick={() => setDraft(undefined)}>
                      {language.t("common.cancel")}
                    </Button>
                  </div>
                </Show>
              </section>

              <section class="settings-section" id="settings-memory">
                <h3 class="settings-section-title">{language.t("multicode.memory.memories")}</h3>
                <SettingsList>
                  <SettingsRow
                    title={language.t("multicode.memory.enabled.title")}
                    description={language.t("multicode.memory.enabled.description")}
                  >
                    <div data-action="memory-enabled">
                      <Switch
                        checked={info().enabled}
                        disabled={state.busy}
                        onChange={(memory) =>
                          void run(() => sdk.api.experimental.config.update({ memory }), "multicode.memory.changed")
                        }
                        hideLabel
                      >
                        {language.t("multicode.memory.enabled.title")}
                      </Switch>
                    </div>
                  </SettingsRow>
                  <SettingsRow
                    title={language.t("multicode.memory.auto.title")}
                    description={language.t("multicode.memory.auto.description")}
                  >
                    <div data-action="memory-auto">
                      <Switch
                        checked={info().enabled && info().auto}
                        disabled={state.busy || !info().enabled}
                        onChange={(memory_auto) =>
                          void run(
                            () => sdk.api.experimental.config.update({ memory_auto }),
                            "multicode.memory.changed",
                          )
                        }
                        hideLabel
                      >
                        {language.t("multicode.memory.auto.title")}
                      </Switch>
                    </div>
                  </SettingsRow>
                </SettingsList>
                <Key each={info().groups} by={(group) => group.directory ?? ""}>
                  {(group) => (
                    <MemoryGroup
                      directory={group().directory}
                      entries={group().entries}
                      off={!info().enabled}
                      busy={state.busy}
                      onChange={(from, to) => change({ directory: group().directory, from, to })}
                      onDelete={(entry) => void remove(group().directory, entry)}
                    />
                  )}
                </Key>
              </section>

              <Show when={info().base}>
                {(base) => (
                  <section class="settings-section" id="settings-memory-base">
                    <SettingsList>
                      <SettingsRow
                        title={language.t("multicode.memory.base.title")}
                        description={language.t("multicode.memory.base.description")}
                      >
                        <Button
                          variant="neutral"
                          aria-expanded={state.base}
                          onClick={() => setState("base", (open) => !open)}
                        >
                          {language.t(state.base ? "multicode.memory.base.hide" : "multicode.memory.base.show")}
                        </Button>
                      </SettingsRow>
                      <Show when={state.base}>
                        <pre class="multicode-memory-base" tabIndex={0}>
                          {base().content}
                        </pre>
                      </Show>
                    </SettingsList>
                  </section>
                )}
              </Show>
            </>
          )}
        </Show>
      </div>
    </>
  )
}

function MemoryGroup(props: {
  directory: string | null
  entries: readonly Entry[]
  off: boolean
  busy: boolean
  /** Adds without `from`, otherwise changes that line. Answers whether it worked. */
  onChange: (from: string | undefined, to: string) => Promise<boolean>
  onDelete: (entry: Entry) => void
}) {
  const language = useLanguage()
  const [adding, setAdding] = createSignal("")
  const [editing, setEditing] = createStore<{ text?: string; value: string }>({ value: "" })
  // A line written twice by hand shows once: rows are told apart by their text.
  const entries = () =>
    props.entries.filter((entry, index) => props.entries.findIndex((other) => other.text === entry.text) === index)
  const name = () => props.directory?.split(/[\\/]/).findLast(Boolean) ?? props.directory

  const add = async () => {
    const text = adding().trim()
    if (text && (await props.onChange(undefined, text))) setAdding("")
  }

  const finish = async () => {
    const value = editing.value.trim()
    if (editing.text === undefined || !value) return
    if (value === editing.text || (await props.onChange(editing.text, value))) setEditing("text", undefined)
  }

  return (
    <div class="multicode-memory-group" data-off={props.off ? "" : undefined}>
      <div class="flex min-w-0 items-baseline gap-2">
        <h4 class="shrink-0 text-12-medium text-v2-text-text-base">
          {props.directory === null ? language.t("multicode.memory.all") : name()}
        </h4>
        <span class="min-w-0 truncate text-11-regular text-v2-text-text-muted" title={props.directory ?? undefined}>
          {props.directory ?? language.t("multicode.memory.all.description")}
        </span>
      </div>
      <SettingsList>
        <Key each={entries()} by="text">
          {(entry) => (
            <div class="multicode-memory-row">
              <Show
                when={editing.text === entry().text}
                fallback={
                  <>
                    <div class="multicode-memory-text">
                      <span>{entry().text}</span>
                      <Show when={entry().detail}>
                        {(detail) => (
                          <details>
                            <summary>{language.t("multicode.memory.detail")}</summary>
                            <pre>{detail()}</pre>
                          </details>
                        )}
                      </Show>
                    </div>
                    <div class="multicode-memory-actions">
                      <IconButton
                        type="button"
                        icon={<Icon name="edit" />}
                        variant="ghost-muted"
                        aria-label={language.t("multicode.memory.edit", { text: entry().text })}
                        disabled={props.busy}
                        onClick={() => setEditing({ text: entry().text, value: entry().text })}
                      />
                      <IconButton
                        type="button"
                        icon={<Icon name="trash" />}
                        variant="ghost-muted"
                        aria-label={language.t("multicode.memory.delete", { text: entry().text })}
                        disabled={props.busy}
                        onClick={() => props.onDelete(entry())}
                      />
                    </div>
                  </>
                }
              >
                <form
                  class="multicode-memory-form"
                  onSubmit={(event) => {
                    event.preventDefault()
                    void finish()
                  }}
                  onKeyDown={(event) => {
                    // Escape leaves the line, not Settings.
                    if (event.key !== "Escape" || event.isComposing) return
                    event.preventDefault()
                    setEditing("text", undefined)
                  }}
                >
                  <TextInput
                    ref={(input) => queueMicrotask(() => input.focus())}
                    aria-label={language.t("multicode.memory.edit", { text: entry().text })}
                    value={editing.value}
                    maxLength={MAX_TEXT}
                    readOnly={props.busy}
                    onInput={(event) => setEditing("value", event.currentTarget.value)}
                  />
                  <Button type="submit" variant="neutral" disabled={props.busy || !editing.value.trim()}>
                    {language.t("common.save")}
                  </Button>
                  <Button variant="ghost-muted" onClick={() => setEditing("text", undefined)}>
                    {language.t("common.cancel")}
                  </Button>
                </form>
              </Show>
            </div>
          )}
        </Key>
        <div class="multicode-memory-row">
          <form
            class="multicode-memory-form"
            onSubmit={(event) => {
              event.preventDefault()
              void add()
            }}
          >
            <TextInput
              aria-label={language.t("multicode.memory.add.placeholder")}
              placeholder={language.t("multicode.memory.add.placeholder")}
              value={adding()}
              maxLength={MAX_TEXT}
              readOnly={props.busy}
              onInput={(event) => setAdding(event.currentTarget.value)}
            />
            <Button type="submit" variant="neutral" disabled={props.busy || !adding().trim()}>
              {language.t("multicode.memory.add")}
            </Button>
          </form>
        </div>
      </SettingsList>
    </div>
  )
}
