export * as ContextLimit from "./context-limit.js"

import { makeGlobalNode } from "@opencode/util/effect/app-node"
import { Context, Layer } from "effect"
import type { SessionRunnerModel } from "./runner/model.js"
import type { SessionSchema } from "./schema.js"

/**
 * MoruDesk: the context window of a gateway model whose length nobody states. LiteLLM reports none for the Ollama models
 * behind it, and the 200k every model starts with is far past what such a server runs with, so automatic compaction
 * never came before the server ran out of room. The window starts small instead and follows what the server shows.
 */
export const ASSUMED = 65_536
/** Below this there is no room for the system prompt and the tools, so no evidence takes the window lower. */
const MIN_REJECTED = 4_096
/** A count that falls short is weaker evidence than a rejection, so it stops higher. */
const MIN_CUT = 16_384
/** A rejection that does not name the limit leaves the window at this share of the request that was too long. */
const REJECTED_SHARE = 0.85
/**
 * Fewest tokens the provider can count for each one estimated. Korean on gpt-oss comes to about 0.65 and text with long
 * runs of spaces or dashes to less.
 */
const FEWEST_COUNTED = 0.4
const NOISE = 1_000
/** A count this far below an earlier one leaves out the part the server had cached; it says nothing about the window. */
const PARTIAL_COUNT = 1 / 3

/** Estimated tokens of one request. Pictures are apart, as estimates of them are too rough to compare. */
export type Sent = { readonly text: number; readonly reasoning: number; readonly media: number }

export interface Interface {
  /** Gives a gateway model without a stated length the window learned for it so far, marked `assumedWindow`. */
  readonly apply: (resolved: SessionRunnerModel.Resolved) => SessionRunnerModel.Resolved
  /** Learns from a request rejected as too long, of about `tokens`. Returns the window when it changed. */
  readonly rejected: (
    resolved: SessionRunnerModel.Resolved,
    input: { readonly message: string; readonly tokens: number },
  ) => number | undefined
  /**
   * Learns from the size the provider counted for a request it answered. Ollama drops the oldest messages of a prompt
   * that is too long and answers without a word about it: the conversation grew, and the count did not. Returns the
   * window when it changed.
   */
  readonly answered: (
    sessionID: SessionSchema.ID,
    resolved: SessionRunnerModel.Resolved,
    input: { readonly sent: Sent; readonly counted: number },
  ) => number | undefined
}

export class Service extends Context.Service<Service, Interface>()("@opencode/ContextLimit") {}

const LIMIT_PATTERNS: ReadonlyArray<RegExp> = [
  /maximum context length (?:is|of)\s*\(?([\d,]+)/i,
  /maximum context length\s*\(([\d,]+)\)/i,
  /([\d,]+) maximum context length/i,
  /context (?:size|length|window)(?: is| of)?(?: only)?\s*\(?([\d,]+)/i,
  /\bn_ctx\\?"?\s*[:=]\s*(\d+)/i,
  />\s*([\d,]+) maximum/i,
]

/** The window a rejection names, if any. */
export const parseLimit = (message: string) => {
  const found = LIMIT_PATTERNS.map((pattern) => pattern.exec(message)?.[1]).find((value) => value !== undefined)
  const tokens = found === undefined ? NaN : Number.parseInt(found.replaceAll(",", ""), 10)
  return tokens >= MIN_REJECTED ? tokens : undefined
}

/** Only a gateway model that neither the gateway nor the config gives a length. */
const unknown = (resolved: SessionRunnerModel.Resolved) =>
  resolved.assumedWindow === true ||
  (resolved.ref.providerID === "litellm" && !resolved.limit.context && !resolved.limit.input)

// Per route, as in ThinkingSignature: every Session on the route shares what one of them learned, and another gateway
// address starts over.
const key = (resolved: SessionRunnerModel.Resolved) => {
  const baseURL = resolved.model.api.baseURL
  return `${resolved.ref.providerID}/${resolved.ref.id}/${typeof baseURL === "string" ? baseURL : ""}`
}

type Track = {
  readonly route: string
  readonly sent: Sent
  /** The most any earlier count exceeded its fewest possible tokens by, so the next count is at least this above its own. */
  readonly base: number
  /** The largest prompt counted. The window holds at least this. */
  readonly peak: number
}

export const layer = Layer.sync(Service, () => {
  const windows = new Map<string, number>()
  const tracks = new Map<SessionSchema.ID, Track>()
  const current = (route: string) => windows.get(route) ?? ASSUMED
  const learn = (route: string, window: number) => {
    if (window === current(route)) return undefined
    windows.set(route, window)
    return window
  }

  return Service.of({
    apply: (resolved) =>
      unknown(resolved)
        ? { ...resolved, assumedWindow: true, limit: { ...resolved.limit, context: current(key(resolved)) } }
        : resolved,
    rejected: (resolved, input) => {
      if (!unknown(resolved)) return undefined
      const route = key(resolved)
      const named = parseLimit(input.message)
      if (named !== undefined) return learn(route, named)
      return learn(route, Math.min(current(route), Math.max(MIN_REJECTED, Math.floor(input.tokens * REJECTED_SHARE))))
    },
    answered: (sessionID, resolved, input) => {
      if (!unknown(resolved) || input.counted <= 0) return undefined
      const route = key(resolved)
      const last = tracks.get(sessionID)
      // Counts compare only while the conversation just grows. A compaction, a revert, fewer tools or dropped pictures
      // start over.
      const grew =
        last !== undefined &&
        last.route === route &&
        input.sent.text >= last.sent.text &&
        input.sent.media >= last.sent.media
      const base = grew ? last.base : 0
      const peak = grew ? last.peak : 0
      if (input.counted < peak * PARTIAL_COUNT) return undefined

      // Some chat templates leave out the reasoning of earlier turns.
      const fewest = base + input.sent.text * FEWEST_COUNTED - input.sent.reasoning - NOISE
      const largest = Math.max(peak, input.counted)
      if (input.counted < fewest) {
        tracks.delete(sessionID)
        return learn(route, Math.min(current(route), Math.max(MIN_CUT, largest)))
      }

      tracks.set(sessionID, {
        route,
        sent: input.sent,
        base: Math.max(base, input.counted - input.sent.text * FEWEST_COUNTED),
        peak: largest,
      })
      // The server took more than the window assumed for it. Windows are nearly always a power of two.
      if (input.counted <= current(route)) return undefined
      return learn(route, 2 ** Math.ceil(Math.log2(input.counted)))
    },
  })
})

export const node = makeGlobalNode({ service: Service, layer, deps: [] })
