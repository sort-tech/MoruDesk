import { expect, test } from "bun:test"
import { spinnerCss } from "../../script/generate-spinner"
import { waveDots, waveLevel } from "./spinner-wave"

const phases = Array.from({ length: 240 }, (_, step) => step / 240)

test("the three dots stay inside the viewBox and never touch", () => {
  phases.forEach((phase) => {
    const dots = waveDots(phase)

    expect(dots).toHaveLength(3)
    dots.forEach((dot, index) => {
      expect(dot.x - dot.radius).toBeGreaterThanOrEqual(0)
      expect(dot.x + dot.radius).toBeLessThanOrEqual(16)
      expect(dot.y - dot.radius).toBeGreaterThanOrEqual(0)
      expect(dot.opacity).toBeGreaterThan(0.3)
      expect(dot.opacity).toBeLessThanOrEqual(1)
      if (index > 0) expect(dot.x - dot.radius).toBeGreaterThan(dots[index - 1]!.x + dots[index - 1]!.radius)
    })
  })
})

test("the wave runs left to right, each dot peaking after the one before it", () => {
  const peak = (dot: number) => phases.reduce((best, phase) => (waveLevel(dot, phase) > waveLevel(dot, best) ? phase : best))

  expect(peak(0)).toBeLessThan(peak(1))
  expect(peak(1)).toBeLessThan(peak(2))
})

// The committed frames must be the wave's: run `bun run generate:spinner` after changing spinner-wave.ts.
test("spinner-frames.css is what generate-spinner.ts writes", async () => {
  const committed = await Bun.file(new URL("./spinner-frames.css", import.meta.url)).text()

  expect(committed.replaceAll("\r\n", "\n")).toBe(spinnerCss())
})
