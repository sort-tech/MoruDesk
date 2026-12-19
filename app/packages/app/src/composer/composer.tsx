import { For, Show, createEffect, createMemo, createSignal, onCleanup, untrack, type JSX } from "solid-js"
import { makeEventListener } from "@solid-primitives/event-listener"
import { createMediaQuery } from "@solid-primitives/media"
import { Badge } from "@opencode/ui/badge"
import { Button } from "@opencode/ui/button"
import { useDialog } from "@opencode/ui/context/dialog"
import { Icon } from "@opencode/ui/icon"
import { Keybind } from "@opencode/ui/keybind"
import { Slash } from "@opencode/ui/slash"
import { Tooltip } from "@opencode/ui/tooltip"
import { ComposerEditor, ComposerEditorConfiguredSelect } from "./editor/editor"
import type { ComposerSelectControl } from "./editor/interaction"
import { DialogSelectModel, ModelSelectorDrawer } from "@/providers/models/select-dialog"
import { hiddenProviders } from "@/providers/catalog/order"
import { formatKeybind, useCommand } from "@/shell/commands/command"
import { useLanguage } from "@/runtime/i18n/language"
import { useSettings } from "@/settings/model"
import { useSettingsDialog } from "@/settings/command"
import { useUsageFormat } from "@/usage/format"
import type { ModelBadge } from "@/usage/limits"
import type { ComposerModel } from "./model"
import type { ComposerModelLabel } from "./model-label"
import {
  createModelChipState,
  selectModelChipPending,
  transitionModelChip,
  type ModelChipEvent,
} from "./model-chip-machine"

export function Composer(props: {
  class?: string
  model: ComposerModel
  borderUnderlay?: boolean
  readOnly?: boolean
  suggestionBoundary?: () => HTMLElement | undefined
}) {
  // MoruDesk: with no gateway connected, the model chip opens the connection settings, not OpenCode's free models and
  // sign-ups for other providers: models come only from the company's gateway.
  const openConnection = useSettingsDialog("providers")
  const command = useCommand()
  const language = useLanguage()

  const modelName = () => {
    const preview = props.model.model.preview

    if (preview) return preview.model
    const selection = props.model.model.selection
    const model = selection.current()

    // MoruDesk: OpenCode's own models (Zen, Go) are never offered, so a session that still holds one asks for a model.
    if (model && !hiddenProviders.has(model.provider.id)) return model.name
    if (model) return language.t("command.model.choose")
    const key = selection.key()

    if (key) return language.t("dialog.model.unavailable", { model: key.modelID })

    return language.t("dialog.model.select.title")
  }

  const hiddenModel = () => {
    const current = props.model.model.selection.current()

    return !!current && hiddenProviders.has(current.provider.id)
  }

  const modelLabel = () => {
    const preview = props.model.model.preview
    const label = preview ? preview.label : props.model.model.label

    if (label && !hiddenModel()) return label

    if (hiddenModel()) return { model: modelName() }

    return { provider: preview ? preview.provider : props.model.model.providerName, model: modelName() }
  }

  return (
    <div class="flex flex-col gap-3">
      <ComposerEditor
        controller={props.model}
        borderUnderlay={props.borderUnderlay}
        readOnly={props.readOnly}
        class={props.class}
        modelControlsVisible={false}
        agentControlVisible={false}
        attachKeybind={command.keybindParts("file.attach")}
        attachShortcut={command.keybind("file.attach")}
        alternateKeybind={[formatKeybind("mod", language.t), "↵"]}
        queueFirstKeybind={[formatKeybind("alt", language.t), "↵"]}
        queueFirstLabel={language.t("session.queue.first")}
        exitShellKeybind={[formatKeybind("esc", language.t)]}
        suggestionBoundary={props.suggestionBoundary}
        modelControl={
          <ComposerModelControl
            loading={props.model.model.loading}
            preview={!!props.model.model.preview}
            paid={props.model.model.paid}
            badge={hiddenModel() ? undefined : (props.model.model.preview ?? props.model.model).badge}
            title={language.t("command.model.choose")}
            keybind={command.keybindParts("model.choose")}
            model={props.model.model.selection}
            label={modelLabel()}
            onClose={props.model.restoreFocus}
            onUnpaidClick={openConnection}
          />
        }
      />
      <ComposerFooter
        model={props.model}
        readOnly={props.readOnly}
        loading={props.model.model.loading && !props.model.model.preview}
        fallback={
          <ComposerModelControl
            loading={props.model.model.loading}
            preview={!!props.model.model.preview}
            paid={props.model.model.paid}
            badge={hiddenModel() ? undefined : (props.model.model.preview ?? props.model.model).badge}
            title={language.t("command.model.choose")}
            keybind={command.keybindParts("model.choose")}
            model={props.model.model.selection}
            label={modelLabel()}
            onClose={props.model.restoreFocus}
            onUnpaidClick={openConnection}
          />
        }
      />
    </div>
  )
}

// MultiCode: like Claude Code, the model and effort pickers sit under the box in that order, as menus, and the agent
// (Build / Plan) sits at the far right. Without a paid model the old chip stays, and opens the connection settings.
function ComposerFooter(props: {
  model: ComposerModel
  readOnly?: boolean
  loading: boolean
  fallback: JSX.Element
}) {
  const language = useLanguage()
  const command = useCommand()
  const view = props.model.view
  const selection = () => props.model.model.selection
  const key = (item: { id: string; provider: { id: string } }) => `${item.provider.id}:${item.id}`

  const models: ComposerSelectControl = {
    options: () => {
      // MoruDesk: OpenCode's own models (Zen, Go) are not offered; models come from the company's gateway.
      const all = selection()
        .list()
        .filter((item) => !hiddenProviders.has(item.provider.id))
      const shown = all.filter((item) => selection().visible({ providerID: item.provider.id, modelID: item.id }))

      return (shown.length > 0 ? shown : all)
        .toSorted((a, b) => a.name.localeCompare(b.name))
        .map((item) => ({ id: key(item), label: item.name, providerID: item.provider.id }))
    },
    // A Session keeps its model even after the gateway stops serving it; say "Choose model" then, not nothing.
    current: () => {
      const item = selection().current()

      return item ? key(item) : language.t("command.model.choose")
    },
    onSelect: (id) => {
      const item = selection()
        .list()
        .find((entry) => key(entry) === id)

      if (item) selection().set({ providerID: item.provider.id, modelID: item.id }, { recent: true })
      props.model.restoreFocus()
    },
    keybind: () => command.keybindParts("model.choose"),
  }

  // Effort levels arrive as the provider's raw names (low, medium, high); people read them in their language.
  // "Default" sends no level and leaves it to the server; MultiCode picks medium instead, so what the menu shows is what
  // the request carries. Models without a medium level keep the default entry.
  const hasMedium = (control: ComposerSelectControl) => control.options().some((option) => option.id === "medium")

  createEffect(() => {
    const control = view.variant

    if (control && control.current() === "default" && hasMedium(control)) untrack(() => control.onSelect("medium"))
  })

  const effort = (control: ComposerSelectControl): ComposerSelectControl => ({
    ...control,
    options: () =>
      control.options().filter((option) => option.id !== "default" || !hasMedium(control)).map((option) => {
        const key = `multicode.effort.${option.id}`
        const label = language.t(key as never)

        return { ...option, label: label && label !== key ? label : option.label }
      }),
  })

  // Like Claude Code, one menu sets how much the agent may do on its own: ask for everything, accept file edits, run
  // on its own (deletes and installs still ask), or only plan. Other agents a user added stay in the menu by name.
  const settings = useSettings()
  const BUILD = "build"
  const PLAN = "plan"
  const MODES = ["manual", "acceptEdits", "auto"] as const

  const modes = (control: ComposerSelectControl): ComposerSelectControl => ({
    ...control,
    options: () => {
      const agents = control.options()
      const others = agents.filter((option) => option.id !== BUILD && option.id !== PLAN)
      const base = agents.some((option) => option.id === BUILD)
        ? MODES.map((mode) => ({
            id: mode,
            label: language.t(`multicode.mode.${mode}`),
            description: language.t(`multicode.mode.${mode}.description`),
          }))
        : []
      const plan = agents.some((option) => option.id === PLAN)
        ? [{ id: "plan", label: language.t("multicode.mode.plan"), description: language.t("multicode.mode.plan.description") }]
        : []

      return [...base, ...plan, ...others]
    },
    current: () => {
      const agent = control.current()

      if (agent === PLAN) return "plan"

      if (agent === BUILD) return settings.permissions.mode()

      return agent
    },
    onSelect: (id) => {
      if (id === "plan") return control.onSelect(PLAN)
      const mode = MODES.find((item) => item === id)

      if (!mode) return control.onSelect(id)
      settings.permissions.setMode(mode)

      if (control.current() !== BUILD) control.onSelect(BUILD)
    },
  })

  return (
    <Show when={!props.readOnly}>
      <div data-slot="multicode-composer-footer" class="flex min-w-0 items-center gap-0.5 px-1">
        <ComposerMediaActions model={props.model} />
        <div class="flex-1" />
        <Show when={!props.loading}>
          <Show when={props.model.model.paid && models.options().length > 0} fallback={props.fallback}>
            <ComposerEditorConfiguredSelect
              model
              fitMenuToOptions
              title={language.t("command.model.choose")}
              control={models}
            />
          </Show>
          <Show when={view.variant} keyed>
            {(control) => (
              <Show when={control.options().length > 1}>
                <ComposerEditorConfiguredSelect
                  fitMenuToOptions
                  title={language.t("ui.promptInput.chooseVariant")}
                  keybind={["Shift", "Mod", "D"]}
                  control={effort(control)}
                />
              </Show>
            )}
          </Show>
        </Show>
        <Show when={view.agent} keyed>
          {(control) => (
            <ComposerEditorConfiguredSelect
              fitMenuToOptions
              title={language.t("multicode.mode.title")}
              heading={language.t("multicode.mode.heading")}
              keybind={["Mod", "."]}
              control={modes(control)}
            />
          )}
        </Show>
      </div>
    </Show>
  )
}

// MultiCode: a one-click start for the gateway's image command, shown when the server has it.
const MEDIA_COMMANDS = [
  { name: "image", icon: "outline-photo", label: "multicode.composer.image" },
] as const

function ComposerMediaActions(props: { model: ComposerModel; disabled?: boolean }) {
  const language = useLanguage()
  const available = createMemo(() => {
    const names = new Set(props.model.serverCommands ?? [])

    return MEDIA_COMMANDS.filter((item) => names.has(item.name))
  })

  return (
    <Show when={!props.disabled && available().length > 0}>
      <div data-slot="composer-media-actions" class="flex min-w-0 shrink items-center gap-1 overflow-hidden">
        <For each={available()}>
          {(item) => (
            <Button
              variant="ghost-muted"
              size="small"
              icon={item.icon}
              class="whitespace-nowrap"
              data-action={`composer-${item.name}`}
              onMouseDown={(event: MouseEvent) => event.preventDefault()}
              onClick={() => props.model.startCommand(item.name)}
            >
              {language.t(item.label)}
            </Button>
          )}
        </For>
      </div>
    </Show>
  )
}

function ComposerModelControl(props: {
  loading: boolean
  preview: boolean
  paid: boolean
  badge?: ModelBadge
  title: string
  keybind: string[]
  model: ComposerModel["model"]["selection"]
  label: ComposerModelLabel
  onClose: () => void
  onUnpaidClick: () => void
}) {
  // A preview paints the chip in its resting state, and the loaded names replace it in place.
  const shouldAnimate = createMemo<boolean>((previous) => previous ?? (props.loading && !props.preview))
  const mobile = createMediaQuery("(max-width: 767px)")
  const dialog = useDialog()
  const language = useLanguage()
  const format = useUsageFormat()

  const badge = () => {
    const value = props.badge

    if (!value) return

    if (value.kind === "free") return { label: language.t("model.tag.free"), danger: false }

    return {
      label: language.t("usage.budget.left", { amount: format.money(value.left, "auto") }),
      danger: value.danger,
    }
  }

  const open = (detail: number) => {
    if (!props.paid) return props.onUnpaidClick()
    // A pointer open keeps focus in the composer, so the dialog returns it to the caret. A keyboard open
    // (a click with no pointer presses) returns focus to this trigger instead of moving it to the editor.
    void dialog.show(() => <DialogSelectModel model={props.model} />, detail === 0 ? undefined : props.onClose)
  }

  // A previewed chip is visible before the catalog loads, so a click on it opens the dialog once loading finishes,
  // unless the user moved on first.
  const [chip, setChip] = createSignal(createModelChipState())
  const pending = createMemo(() => selectModelChipPending(chip()))
  let timer: ReturnType<typeof setTimeout> | undefined
  let trigger: HTMLButtonElement | undefined

  const dispatch = (event: ModelChipEvent) => {
    const next = transitionModelChip(chip(), event)
    setChip(next.state)
    next.effects.forEach((effect) => {
      if (effect.type === "open") return open(effect.detail)
      clearTimeout(timer)

      if (effect.type === "timer.start")
        timer = setTimeout(() => dispatch({ type: "timed-out", attempt: effect.attempt }), effect.delayMs)
    })
  }

  createEffect(() => {
    if (!props.loading) untrack(() => dispatch({ type: "loaded", mobile: mobile(), dialogOpen: !!dialog.active }))
  })

  createEffect(() => {
    if (mobile() || dialog.active) untrack(() => dispatch({ type: "cancelled" }))
  })

  // Any other press, key or window switch means the user moved on, so the late catalog must not pop the dialog.
  createEffect(() => {
    if (!pending()) return
    const cancel = () => dispatch({ type: "cancelled" })
    makeEventListener(
      document,
      "pointerdown",
      (event) => {
        if (!(event.target instanceof Node && trigger?.contains(event.target))) cancel()
      },
      { capture: true },
    )
    makeEventListener(document, "keydown", cancel, { capture: true })
    makeEventListener(window, "blur", cancel)
  })

  onCleanup(() => dispatch({ type: "disposed" }))

  const content = () => (
    <>
      <span class="flex min-w-0 whitespace-nowrap leading-4">
        <Show when={props.label.provider}>
          {(name) => (
            <>
              <bdi class="min-w-0 shrink-[2] truncate text-v2-text-text-faint">{name()}</bdi>
              <Slash />
              <span class="sr-only">{" / "}</span>
            </>
          )}
        </Show>
        <bdi class="min-w-0 truncate">{props.label.model}</bdi>
      </span>
      <Show when={badge()}>
        {(item) => (
          <Badge class="shrink-0" variant={item().danger ? "danger" : "neutral"}>
            {item().label}
          </Badge>
        )}
      </Show>
      <span class="-ml-0.5 -mr-1 flex shrink-0">
        <Icon name="chevron-down" />
      </span>
    </>
  )

  return (
    <Show when={!props.loading || props.preview}>
      <Tooltip
        inactive={mobile()}
        placement="top"
        value={
          <>
            {props.title}
            <Keybind keys={props.keybind} variant="neutral" />
          </>
        }
      >
        {/* While loading, the drawer would open on a catalog that isn't there yet, so the inert chip stands in. */}
        <Show
          when={mobile() && !props.loading}
          fallback={
            <Button
              ref={trigger}
              data-action="composer-model"
              data-control-type="dialog"
              variant="ghost-muted"
              size="normal"
              class="min-w-0 max-w-[60cqw] justify-start ![font-weight:440]"
              classList={{ "animate-in fade-in": shouldAnimate() }}
              style={{ height: "28px" }}
              aria-busy={pending() || undefined}
              onMouseDown={(event: MouseEvent) => event.preventDefault()}
              onClick={(event: MouseEvent) =>
                dispatch({
                  type: "clicked",
                  detail: event.detail,
                  loading: props.loading,
                  mobile: mobile(),
                  dialogOpen: !!dialog.active,
                })
              }
            >
              {content()}
            </Button>
          }
        >
          <ModelSelectorDrawer
            model={props.model}
            trigger={(triggerProps) => (
              <Button
                {...triggerProps}
                variant="ghost-muted"
                size="normal"
                style={{ height: "28px" }}
                class="min-w-0 max-w-[60cqw] justify-start ![font-weight:440]"
                classList={{ "animate-in fade-in": shouldAnimate() }}
                data-action="composer-model"
                data-control-type="drawer"
              >
                {content()}
              </Button>
            )}
            onClose={props.onClose}
          />
        </Show>
      </Tooltip>
    </Show>
  )
}
