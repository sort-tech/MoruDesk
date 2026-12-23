import { expect, test } from "bun:test"
import { compactionStart, contextBreakdown } from "./context-breakdown"

const part = (source: string, label: string, tokens: number) => ({ source, label, tokens, chars: tokens * 4 })

const usage = {
  estimatedTotal: 1_000,
  window: { measured: 2_000, limit: 10_000, lastOutput: 100, lastReasoning: 0 },
  prompt: {
    source: "live" as const,
    system: [
      part("core/system", "Base harness prompt", 100),
      part("core/codemode", "codemode", 50),
      part("core/skill-guidance", "skill-guidance", 40),
      part("core/instructions", "/repo/AGENTS.md", 30),
    ],
    tools: [
      part("tool/my_media_speech", "my_media_speech", 60),
      part("tool/my_media_image", "my_media_image", 80),
      part("tool/question", "question", 20),
    ],
  },
}

test("splits the counted tokens over the parts, scaled to what the provider counted", () => {
  const parts = contextBreakdown(usage, 2_100, ["my media"])

  expect(parts.map(({ id, tokens }) => [id, tokens])).toEqual([
    ["messages", 1_340],
    ["mcpTools", 280],
    ["systemTools", 140],
    ["systemPrompt", 200],
    ["skills", 80],
    ["memory", 60],
  ])
  expect(parts.reduce((sum, item) => sum + item.tokens, 0)).toBe(2_100)
  expect(parts[1].items.map((item) => item.label)).toEqual(["my_media_image", "my_media_speech"])
})

test("keeps the estimate while no step was measured", () => {
  const parts = contextBreakdown({ ...usage, window: { ...usage.window, measured: 0 } }, 1_000, [])

  expect(parts.find((item) => item.id === "systemTools")?.tokens).toBe(210)
  expect(parts.find((item) => item.id === "mcpTools")).toBeUndefined()
})

test("reads the compaction start from a share only", () => {
  expect(compactionStart("20%")).toBe(80)
  expect(compactionStart("12.5%")).toBe(87.5)
  expect(compactionStart(30_000)).toBeUndefined()
  expect(compactionStart(undefined)).toBeUndefined()
})
