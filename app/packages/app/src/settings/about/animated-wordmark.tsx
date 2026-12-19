import { MORUDESK_BAR_COLOR, MORUDESK_MARK_PATH, MULTICODE_HEIGHT, MULTICODE_WIDTH } from "@opencode/ui/multicode-glyphs"

// MoruDesk: the About page shows the unified M-anvil badge and MoruDesk wordmark.
export function AnimatedWordmark(_props: { active: boolean }) {
  return (
    <svg class="settings-about-wordmark" viewBox={`0 0 ${MULTICODE_WIDTH} ${MULTICODE_HEIGHT}`} aria-hidden="true">
      <rect x="24" y="3" width="36" height="36" rx="9" fill="#1D2733" stroke="rgba(255,255,255,0.08)" stroke-width="1" />
      <g transform="translate(30 12.6) scale(0.24)">
        <path d={MORUDESK_MARK_PATH} fill="#F6F7F9" />
        <rect x="35" y="0.5" width="30" height="7" rx="2.2" fill={MORUDESK_BAR_COLOR} />
      </g>
      <text
        x="70"
        y="31.5"
        font-family="ui-sans-serif, system-ui, -apple-system, sans-serif"
        font-size="30"
        letter-spacing="-0.025em"
      >
        <tspan fill="var(--icon-base)" font-weight="400">Moru</tspan>
        <tspan fill="var(--icon-strong-base)" font-weight="700">Desk</tspan>
      </text>
    </svg>
  )
}
