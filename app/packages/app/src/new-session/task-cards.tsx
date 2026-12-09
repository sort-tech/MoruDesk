import { For, Show, createMemo } from "solid-js"
import type { ComposerModel } from "@/composer/model"
import { useLanguage } from "@/runtime/i18n/language"

// MultiCode: one-click task cards under the new-session composer.
// A card either starts a slash command (shown only when this PC has that command) or fills the composer with a
// ready request whose [대괄호] part the user replaces. Nothing is sent until the user presses Enter.
type TaskCard = {
  id: string
  icon: string
  group: "special" | "docs"
  command?: string
  template?: string
}

const CARDS: TaskCard[] = [
  { id: "voice", icon: "🔊", group: "special", command: "voice" },
  {
    id: "game",
    icon: "🎮",
    group: "special",
    template:
      "아래 게임을 HTML 파일 하나로 만들어 generated 폴더에 저장해 주세요. 외부 라이브러리 없이 HTML·CSS·JavaScript만 쓰고, 다 되면 파일을 열 수 있게 경로를 알려 주세요.\n게임 설명: [예: 위에서 떨어지는 블록을 피하는 게임]",
  },
  {
    id: "chart",
    icon: "📊",
    group: "special",
    template:
      "아래 표로 증감률을 계산해 표로 보여 주고, 막대그래프를 HTML 파일 하나(외부 라이브러리 없이 SVG)로 만들어 generated 폴더에 저장해 주세요.\n표:\n[예: 월별 매출 표를 복사해 붙여 넣으세요]",
  },
  { id: "image", icon: "🖼️", group: "special", command: "image" },
  { id: "video", icon: "🎬", group: "special", command: "video" },
  { id: "ppt", icon: "📑", group: "docs", command: "ppt" },
  { id: "word", icon: "📝", group: "docs", command: "word" },
  { id: "excel", icon: "📈", group: "docs", command: "excel" },
]

export function NewSessionTaskCards(props: { composer: ComposerModel }) {
  const language = useLanguage()
  const available = createMemo(() => {
    const names = new Set(props.composer.serverCommands ?? [])

    return CARDS.filter((card) => !card.command || names.has(card.command))
  })
  const special = () => available().filter((card) => card.group === "special")
  const docs = () => available().filter((card) => card.group === "docs")

  const start = (card: TaskCard) => {
    if (card.command) return props.composer.startCommand(card.command)
    const text = card.template ?? ""
    props.composer.fillText(text)
  }

  const Card = (card: TaskCard) => (
    <button
      type="button"
      data-action={`task-card-${card.id}`}
      onMouseDown={(event: MouseEvent) => event.preventDefault()}
      onClick={() => start(card)}
      class="group flex min-h-[64px] min-w-0 flex-col items-start gap-1 rounded-[10px] border border-v2-border-border-base bg-v2-background-bg-base px-3 py-2.5 text-start transition-[background-color,border-color] hover:border-v2-border-border-strong hover:bg-v2-overlay-simple-overlay-hover focus-visible:outline-2 focus-visible:outline-v2-text-text-accent"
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
    <Show when={props.composer.isBlank()}>
      <div data-component="multicode-task-cards" class="flex flex-col gap-2 px-1 pt-1">
        <Show when={special().length > 0}>
          <div
            class="grid gap-2"
            style={{ "grid-template-columns": `repeat(auto-fit, minmax(${special().length > 4 ? 140 : 160}px, 1fr))` }}
          >
            <For each={special()}>{(card) => Card(card)}</For>
          </div>
        </Show>
        <Show when={docs().length > 0}>
          <div class="flex items-center gap-2 pt-1 text-[12px] text-v2-text-text-faint">
            <span>{language.t("multicode.card.docs.divider")}</span>
            <span class="h-px flex-1 bg-v2-border-border-base" />
          </div>
          <div class="grid grid-cols-3 gap-2">
            <For each={docs()}>{(card) => Card(card)}</For>
          </div>
        </Show>
      </div>
    </Show>
  )
}
