import { MORUDESK_MARK_PATH } from "@opencode/ui/multicode-glyphs"
import { useLanguage } from "@/runtime/i18n/language"

// MoruDesk: the new-session brand lockup matching the M-anvil app icon, plus a one-line tagline for office users.
export function MultiCodeWordmark() {
  const language = useLanguage()
  return (
    <div
      data-component="new-session-wordmark"
      aria-label="MoruDesk"
      role="img"
      class="pointer-events-none mx-auto flex w-full max-w-[720px] select-none flex-col items-center justify-center gap-3 py-4"
    >
      <div data-slot="wordmark-box" class="inline-flex items-center gap-3.5">
        <svg viewBox="0 0 64 64" fill="none" class="size-12 shrink-0" aria-hidden="true">
          <defs>
            <linearGradient id="morudesk-tile-bg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#232E3C" />
              <stop offset="100%" stop-color="#141C25" />
            </linearGradient>
            <linearGradient id="morudesk-bar-amber" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#EC8B37" />
              <stop offset="100%" stop-color="#D96F24" />
            </linearGradient>
          </defs>
          <rect
            x="1"
            y="1"
            width="62"
            height="62"
            rx="15"
            fill="url(#morudesk-tile-bg)"
            stroke="rgba(255,255,255,0.08)"
            stroke-width="1"
          />
          <g transform="translate(11 17.5) scale(0.42)">
            <path d={MORUDESK_MARK_PATH} fill="#F6F7F9" />
            <rect x="35" y="0.5" width="30" height="7" rx="2.2" fill="url(#morudesk-bar-amber)" />
          </g>
        </svg>
        <span class="text-[38px] leading-none tracking-[-0.025em]" style={{ "font-family": "inherit" }}>
          <span style={{ color: "var(--icon-base)", "font-weight": "400" }}>Moru</span>
          <span style={{ color: "var(--icon-strong-base)", "font-weight": "700" }}>Desk</span>
        </span>
      </div>
      <p class="text-[13.5px] leading-normal text-v2-text-text-faint">{language.t("morudesk.home.tagline")}</p>
    </div>
  )
}
