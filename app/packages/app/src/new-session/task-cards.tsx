import { For, Show, createMemo } from "solid-js"
import type { ComposerModel } from "@/composer/model"
import { useLanguage } from "@/runtime/i18n/language"

// MoruDesk: one-click office tasks under the new-session composer. A card puts its slash command in the composer and is
// shown only when this PC has that command. Nothing is sent until the user presses Enter.
const CARDS = [
  { id: "hwp", icon: "📄" },
  { id: "summarize", icon: "📋" },
  { id: "polish", icon: "✍️" },
  { id: "excel", icon: "📊" },
  { id: "compare", icon: "🔍" },
  { id: "translate", icon: "🌐" },
] as const

export function NewSessionTaskCards(props: { composer: ComposerModel }) {
  const language = useLanguage()
  const available = createMemo(() => {
    const names = new Set(props.composer.serverCommands ?? [])

    return CARDS.filter((card) => names.has(card.id))
  })

  const Card = (card: (typeof CARDS)[number]) => (
    <button
      type="button"
      data-action={`task-card-${card.id}`}
      onMouseDown={(event: MouseEvent) => event.preventDefault()}
      onClick={() => props.composer.startCommand(card.id)}
      class="group flex min-h-[64px] min-w-0 flex-col items-start gap-1 rounded-[10px] border border-v2-border-border-base bg-v2-background-bg-base px-3 py-2.5 text-start transition-[background-color,border-color,box-shadow] hover:border-[#E68A3E]/55 hover:bg-v2-overlay-simple-overlay-hover hover:shadow-[0_2px_8px_rgba(230,138,62,0.08)] focus-visible:outline-2 focus-visible:outline-[#E68A3E]/80"
    >
      <span class="flex items-center gap-1.5 text-[13px] font-[530] text-v2-text-text-base">
        <span aria-hidden="true" class="text-[15px] leading-none">
          {card.icon}
        </span>
        {language.t(`multicode.card.${card.id}.title`)}
      </span>
      <span class="truncate text-[12px] text-v2-text-text-muted">
        {language.t(`multicode.card.${card.id}.description`)}
      </span>
    </button>
  )

  return (
    <Show when={props.composer.isBlank() && available().length > 0}>
      <div data-component="multicode-task-cards" class="flex flex-col gap-2 px-1 pt-1">
        <div class="grid grid-cols-3 gap-2">
          <For each={available()}>{(card) => Card(card)}</For>
        </div>
        <p class="text-center text-[12px] text-v2-text-text-faint">{language.t("multicode.card.notice")}</p>
      </div>
    </Show>
  )
}
