import { MULTICODE_HEIGHT, MULTICODE_LETTERS, MULTICODE_WIDTH } from "@opencode/ui/multicode-glyphs"

// MultiCode: the new-session wordmark in place of the interactive OpenCode one, drawn the same way: faint letters,
// "multi" in the base colour and "code" in the strong one.
export function MultiCodeWordmark() {
  return (
    <div
      data-component="new-session-wordmark"
      aria-label="MultiCode"
      role="img"
      class="pointer-events-none mx-auto w-full max-w-[720px] text-v2-background-bg-inverse"
    >
      <div data-slot="wordmark-box" class="relative mx-auto aspect-[228/42] w-4/5">
        <svg viewBox={`0 0 ${MULTICODE_WIDTH} ${MULTICODE_HEIGHT}`} fill="none" class="block size-full overflow-visible">
          <g class="opacity-[0.16]">
            {MULTICODE_LETTERS.map((letter) => (
              <>
                {letter.counter && <path d={letter.counter} fill="var(--icon-weak-base)" />}
                <path d={letter.d} fill={letter.strong ? "var(--icon-strong-base)" : "var(--icon-base)"} />
              </>
            ))}
          </g>
        </svg>
      </div>
    </div>
  )
}
