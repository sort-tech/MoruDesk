// The activity spinner: three dots in a row that rise and brighten one after another, a wave from left to right.
//
// The browser never runs this file. `script/generate-spinner.ts` bakes it into the APNG frames in `spinner-frames.css`,
// and `Spinner` only paints those frames. After changing anything here, run `bun run generate:spinner` in packages/ui
// and commit the regenerated `spinner-frames.css`: `spinner-wave.test.ts` fails until the frames match these dots.

/** Seconds per loop. */
export const waveLoop = 1.2

/** Frames per second baked into the APNG. Browsers stretch frames of 10 ms or less to 100 ms, so stay under 100. */
export const waveFps = 50

export const waveFrameCount = Math.round(waveLoop * waveFps)

/** Dot radius and the centres of the three dots, in a 16-unit viewBox. */
const radius = 1.9

const centres = [3, 8, 13]

/** How far a dot rises at the top of its wave, in viewBox units. */
const lift = 1.6

/** Opacity of a resting dot: dim but always visible, so the row never reads as empty. */
const dim = 0.35

/** Each dot starts its wave this much of the loop after the one on its left. */
const stagger = 0.16

/** Share of the loop a dot spends in its wave; it rests for the rest. */
const wave = 0.5

/** A dot's level at loop phase 0–1: 0 at rest, 1 at the top of its wave, eased in and out. */
export function waveLevel(dot: number, phase: number) {
  const t = frac(phase - dot * stagger) / wave

  return t >= 1 ? 0 : (1 - Math.cos(t * 2 * Math.PI)) / 2
}

/** The dots at loop phase 0–1, positioned in a 16-unit viewBox. */
export function waveDots(phase: number) {
  return centres.map((x, dot) => {
    const level = waveLevel(dot, phase)

    return { x, y: 8 - lift * level, radius, opacity: dim + (1 - dim) * level }
  })
}

/** Opacity 0–1 of the point (x, y) of the 16-unit viewBox at loop phase 0–1. */
export function waveAlpha(phase: number, x: number, y: number) {
  const dot = waveDots(phase).find((dot) => (x - dot.x) ** 2 + (y - dot.y) ** 2 <= dot.radius ** 2)

  return dot?.opacity ?? 0
}

function frac(value: number) {
  return value - Math.floor(value)
}
