import { MULTICODE_HEIGHT, MULTICODE_LETTERS, MULTICODE_WIDTH } from "./multicode-glyphs"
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
      {/* MultiCode: a pixel "m" in place of the OpenCode "o". */}
      <path data-slot="logo-logo-mark-o" d="M0 0H16V20H12V4H10V20H6V4H4V20H0V0Z" fill="var(--icon-strong-base)" />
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
      <path d="M0 0H80V100H60V20H50V100H30V20H20V100H0V0Z" fill="var(--icon-strong-base)" />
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
      <g>
        {MULTICODE_LETTERS.map((letter) => (
          <>
            {letter.counter && <path d={letter.counter} fill="var(--icon-weak-base)" />}
            <path d={letter.d} fill={letter.strong ? "var(--icon-strong-base)" : "var(--icon-base)"} />
          </>
        ))}
      </g>
    </svg>
  )
}
