import { MORUDESK_BAR_COLOR, MORUDESK_MARK_PATH, MULTICODE_HEIGHT, MULTICODE_WIDTH } from "../../components/multicode-glyphs"
import { createUniqueId, type ComponentProps } from "solid-js"

export function Wordmark(
  props: Pick<ComponentProps<"svg">, "class"> & { fade?: boolean; muted?: boolean; outline?: boolean },
) {
  const mask = createUniqueId()
  const maskGradient = createUniqueId()

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 720 129"
      fill="none"
      classList={{
        [props.class ?? ""]: !!props.class,
        "overflow-visible [&_path]:[vector-effect:non-scaling-stroke]": props.outline,
      }}
    >
      <g opacity={props.muted === false ? 1 : 0.6} class="[[data-color-scheme=dark]_&]:opacity-100">
        <g mask={props.fade === false ? undefined : `url(#${mask})`}>
          <g
            opacity={props.muted === false ? 1 : 0.16 * 0.7}
            fill={props.outline ? "none" : "currentColor"}
            stroke={props.outline ? "currentColor" : undefined}
            stroke-width={props.outline ? 1 : undefined}
          >
            {/* MoruDesk: M-anvil mark + clean MoruDesk lockup scaled into this 720×129 box, centred. */}
            <g transform={`translate(${(720 - MULTICODE_WIDTH * (129 / MULTICODE_HEIGHT)) / 2} 0) scale(${129 / MULTICODE_HEIGHT})`}>
              <g transform="translate(24 9.5) scale(0.32)">
                <path pathLength={props.outline ? 1 : undefined} d={MORUDESK_MARK_PATH} />
                <rect
                  x="35"
                  y="0.5"
                  width="30"
                  height="7"
                  rx="2.2"
                  fill={props.outline ? "none" : MORUDESK_BAR_COLOR}
                  stroke={props.outline ? "currentColor" : undefined}
                />
              </g>
              <text
                x="68"
                y="31.5"
                font-family="ui-sans-serif, system-ui, -apple-system, sans-serif"
                font-size="30"
                letter-spacing="-0.025em"
              >
                <tspan font-weight="400">Moru</tspan>
                <tspan font-weight="700">Desk</tspan>
              </text>
            </g>
          </g>
        </g>
      </g>
      <defs>
        <mask id={mask} style="mask-type:alpha" maskUnits="userSpaceOnUse" x="0" y="0" width="720" height="129">
          <rect width="720" height="129" fill={`url(#${maskGradient})`} />
        </mask>
        <linearGradient id={maskGradient} x1="360" y1="68" x2="360" y2="129" gradientUnits="userSpaceOnUse">
          <stop stop-color="white" stop-opacity="0.7" />
          <stop offset="1" stop-color="white" stop-opacity="0" />
        </linearGradient>
      </defs>
    </svg>
  )
}
