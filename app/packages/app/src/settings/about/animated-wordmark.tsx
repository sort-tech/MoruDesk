import { MULTICODE_HEIGHT, MULTICODE_LETTERS, MULTICODE_WIDTH } from "@opencode/ui/multicode-glyphs"

// MultiCode: the About page shows the MultiCode wordmark. The OpenCode letter-shuffle animation needs equal-width
// letters, which "multicode" does not have, so this one is still.
export function AnimatedWordmark(_props: { active: boolean }) {
  return (
    <svg class="settings-about-wordmark" viewBox={`0 0 ${MULTICODE_WIDTH} ${MULTICODE_HEIGHT}`} aria-hidden="true">
      {MULTICODE_LETTERS.map((letter) => (
        <>
          {letter.counter && <path class="settings-about-letter-shadow" d={letter.counter} />}
          <path d={letter.d} />
        </>
      ))}
    </svg>
  )
}
