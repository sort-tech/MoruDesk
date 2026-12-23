import { describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { ContextLimit } from "../src/session/context-limit.js"
import type { SessionRunnerModel } from "../src/session/runner/model.js"
import { SessionSchema } from "../src/session/schema.js"

const sessionID = SessionSchema.ID.make("ses_context_limit")
const other = SessionSchema.ID.make("ses_context_limit_other")

const route = (limit: { context: number; input?: number }, providerID = "litellm", baseURL = "http://gw/v1") =>
  ({
    ref: { providerID, id: "gb-model" },
    limit: { output: 32_000, ...limit },
    model: { api: { baseURL } },
  }) as unknown as SessionRunnerModel.Resolved

const unknown = route({ context: 0 })

const run = (body: (limits: ContextLimit.Interface) => void) =>
  Effect.runPromise(
    Effect.gen(function* () {
      body(yield* ContextLimit.Service)
    }).pipe(Effect.provide(ContextLimit.layer)),
  )

const text = (tokens: number, extra: Partial<ContextLimit.Sent> = {}) => ({
  text: tokens,
  reasoning: 0,
  media: 0,
  ...extra,
})

describe("ContextLimit", () => {
  test("reads the window a rejection names", () => {
    for (const [message, limit] of [
      ["This model's maximum context length is 65536 tokens. However, your messages resulted in 71791 tokens.", 65_536],
      ["the request exceeds the available context size (32768 tokens), try increasing it", 32_768],
      ["prompt has 71,791 tokens, but the configured context size is 65,536 tokens", 65_536],
      ["Input exceeds maximum context length (131072)", 131_072],
      ["The prompt is too large for model with 8192 maximum context length", 8_192],
      ['{"error":{"type":"exceed_context_size_error","n_prompt_tokens":70000,"n_ctx":40960}}', 40_960],
      ["prompt is too long: 210000 tokens > 200000 maximum", 200_000],
      ["prompt too long", undefined],
      ["context length is only 10 tokens", undefined],
    ] as const)
      expect(ContextLimit.parseLimit(message)).toBe(limit)
  })

  test("assumes a window only for a gateway model nobody gave one", () =>
    run((limits) => {
      expect(limits.apply(unknown)).toMatchObject({ assumedWindow: true, limit: { context: 65_536, output: 32_000 } })
      for (const known of [
        route({ context: 65_536 }),
        route({ context: 0, input: 8_000 }),
        route({ context: 0 }, "x"),
      ]) {
        expect(limits.apply(known)).toBe(known)
        expect(limits.rejected(known, { message: "maximum context length is 8192", tokens: 9_000 })).toBeUndefined()
        expect(limits.answered(sessionID, known, { sent: text(100_000), counted: 20_000 })).toBeUndefined()
      }
    }))

  test("takes over the window a rejection names, up or down, for every session on that address", () =>
    run((limits) => {
      const assumed = limits.apply(unknown)
      expect(limits.rejected(assumed, { message: "maximum context length is 131072 tokens", tokens: 140_000 })).toBe(
        131_072,
      )
      expect(limits.apply(assumed).limit.context).toBe(131_072)
      expect(limits.rejected(assumed, { message: "maximum context length is 32768 tokens", tokens: 40_000 })).toBe(
        32_768,
      )
      expect(limits.apply(unknown).limit.context).toBe(32_768)
      expect(limits.apply(route({ context: 0 }, "litellm", "http://elsewhere/v1")).limit.context).toBe(65_536)
    }))

  test("goes below a rejected request when the rejection names no window, and never up", () =>
    run((limits) => {
      expect(limits.rejected(unknown, { message: "prompt too long", tokens: 200_000 })).toBeUndefined()
      expect(limits.rejected(unknown, { message: "prompt too long", tokens: 40_000 })).toBe(34_000)
      expect(limits.rejected(unknown, { message: "prompt too long", tokens: 20_000 })).toBe(17_000)
      expect(limits.rejected(unknown, { message: "prompt too long", tokens: 1_000 })).toBe(4_096)
    }))

  test("notices a server that drops the start of the conversation and answers anyway", () =>
    run((limits) => {
      // Grows by 5k a step; the server stops counting at 32,768.
      const learned = Array.from({ length: 12 }, (_, step) => 8_000 + step * 5_000).map((sent) =>
        limits.answered(sessionID, unknown, { sent: text(sent), counted: Math.min(sent, 32_700) }),
      )
      const at = learned.findIndex((window) => window !== undefined)
      expect(learned[at]).toBe(32_700)
      // The second request past the window: 33k sent counted nearly whole, 38k did not.
      expect(at).toBe(6)
      expect(limits.apply(unknown).limit.context).toBe(32_700)
    }))

  test("notices a first message cut to the window", () =>
    run((limits) => {
      expect(limits.answered(sessionID, unknown, { sent: text(100_000), counted: 32_000 })).toBe(32_000)
    }))

  test("keeps the window through counts that differ for other reasons", () =>
    run((limits) => {
      const answered = (sent: ContextLimit.Sent, counted: number, id = sessionID) =>
        expect(limits.answered(id, unknown, { sent, counted })).toBeUndefined()
      answered(text(8_000), 9_000)
      // Korean, which some tokenizers count at two thirds of the estimate.
      answered(text(48_000), 35_000)
      // The next turn's template leaves out 12k tokens of reasoning.
      answered(text(50_000, { reasoning: 12_000 }), 27_000)
      // Only what was not cached yet is counted.
      answered(text(52_000, { reasoning: 12_000 }), 1_500)
      // A compaction, another session and dropped pictures start over.
      answered(text(12_000), 11_000)
      answered(text(60_000), 40_000, other)
      answered(text(20_000, { media: 9_000 }), 30_000)
      answered(text(21_000, { media: 3_000 }), 17_000)
      expect(limits.apply(unknown).limit.context).toBe(65_536)
    }))

  test("grows once the server takes more than the assumed window", () =>
    run((limits) => {
      expect(limits.answered(sessionID, unknown, { sent: text(80_000), counted: 82_000 })).toBe(131_072)
      expect(limits.answered(sessionID, unknown, { sent: text(90_000), counted: 93_000 })).toBeUndefined()
      expect(limits.apply(unknown).limit.context).toBe(131_072)
    }))
})
