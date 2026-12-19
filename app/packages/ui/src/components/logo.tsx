import { MORUDESK_BAR_COLOR, MORUDESK_MARK_PATH, MULTICODE_HEIGHT, MULTICODE_WIDTH } from "./multicode-glyphs"
import { type ComponentProps } from "solid-js"

export const Mark = (props: { class?: string }) => {
  return (
    <svg
      data-component="logo-mark"
      classList={{ [props.class ?? ""]: !!props.class }}
      viewBox="0 0 16 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* MoruDesk: M-anvil symbol matching the desktop app icon. */}
      <g transform="translate(0 4.4) scale(0.16)">
        <path data-slot="logo-logo-mark-o" d={MORUDESK_MARK_PATH} fill="var(--icon-strong-base)" />
        <rect x="35" y="0.5" width="30" height="7" rx="2.2" fill={MORUDESK_BAR_COLOR} />
      </g>
    </svg>
  )
}

export const Splash = (props: Pick<ComponentProps<"svg">, "ref" | "class">) => {
  return (
    <svg
      ref={props.ref}
      data-component="logo-splash"
      classList={{ [props.class ?? ""]: !!props.class }}
      viewBox="0 0 80 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <g transform="translate(0 22) scale(0.8)">
        <path d={MORUDESK_MARK_PATH} fill="var(--icon-strong-base)" />
        <rect x="35" y="0.5" width="30" height="7" rx="2.2" fill={MORUDESK_BAR_COLOR} />
      </g>
    </svg>
  )
}

export const Logo = (props: { class?: string }) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${MULTICODE_WIDTH} ${MULTICODE_HEIGHT}`}
      fill="none"
      classList={{ [props.class ?? ""]: !!props.class }}
    >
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
