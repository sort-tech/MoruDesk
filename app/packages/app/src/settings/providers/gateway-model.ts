// MultiCode: pure helpers for the LiteLLM gateway settings.
import type { ConfigEntry } from "@opencode/client/promise"

export const DEFAULT_PROVIDER_ID = "litellm"

type Gateway = {
  providerID: string
  baseURL: string
  /** True when the config gives the provider a key (e.g. `{env:LITELLM_API_KEY}` from install.cmd), without revealing it. */
  hasKey: boolean
}

/** The global config's LiteLLM provider: the one whose id or name says LiteLLM, else `litellm`. */
export function findGateway(entries: readonly ConfigEntry[]): Gateway | undefined {
  const providers = globalDocuments(entries).flatMap((entry) => Object.entries(entry.info.providers ?? {}))
  const match =
    providers.findLast(([id]) => id === DEFAULT_PROVIDER_ID) ??
    providers.findLast(([id, info]) => /litellm/i.test(id) || /litellm/i.test(info.name ?? ""))

  if (!match) return undefined
  const [providerID] = match
  // Later documents win, so read the last one that sets the address.
  const baseURL = providers
    .filter(([id]) => id === providerID)
    .map(([, info]) => info.settings?.["baseURL"])
    .findLast((value): value is string => typeof value === "string")

  const apiKey = providers
    .filter(([id]) => id === providerID)
    .map(([, info]) => info.settings?.["apiKey"])
    .findLast((value) => value !== undefined)

  return { providerID, baseURL: baseURL ?? "", hasKey: typeof apiKey === "string" && apiKey.length > 0 }
}

export function normalizeBaseURL(value: string) {
  const trimmed = value.trim()

  if (!trimmed) return undefined
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `http://${trimmed}`
  let url: URL

  try {
    url = new URL(withScheme)
  } catch {
    return undefined
  }

  if ((url.protocol !== "http:" && url.protocol !== "https:") || !url.hostname) return undefined
  const base = `${url.origin}${url.pathname}`.replace(/\/+$/, "")

  // LiteLLM's OpenAI-compatible routes live under /v1.
  return /\/v1$/i.test(base) ? base : `${base}/v1`
}

// The global documents come before the first directory entry, as in `globalConfigDocuments`.
function globalDocuments(entries: readonly ConfigEntry[]) {
  const boundary = entries.findIndex((entry) => entry.type === "directory")
  const global = boundary === -1 ? entries : entries.slice(0, boundary)

  return global.filter((entry): entry is Extract<ConfigEntry, { type: "document" }> => entry.type === "document")
}

/** MultiCode: the MCP server that runs the gateway's image, video and speech tools. */
export const MEDIA_SERVER = "media"

// Model names stay empty until the gateway fills them in: the media tools then pick the gateway's own models.
export const MEDIA_DEFAULTS = { image: "", video: "", speech: "", voice: "F1" } as const

export const MEDIA_VOICES = ["F1", "F2", "F3", "F4", "F5", "M1", "M2", "M3", "M4", "M5"] as const

type Media = {
  image: string
  video: string
  speech: string
  voice: string
  /** True when a media key is saved for the tools, without revealing it. */
  hasKey: boolean
}

/** The global config's media MCP server and its gateway settings, or undefined when it is not installed. */
export function findMedia(entries: readonly ConfigEntry[]): Media | undefined {
  const servers = globalDocuments(entries).map((entry) => entry.info.mcp?.servers?.[MEDIA_SERVER])
  const server = servers.findLast((item) => item !== undefined)

  if (!server) return undefined
  const environment = (server.type === "local" ? server.environment : undefined) ?? {}

  return {
    image: environment["LITELLM_IMAGE_MODEL"] ?? MEDIA_DEFAULTS.image,
    video: environment["LITELLM_VIDEO_MODEL"] ?? MEDIA_DEFAULTS.video,
    speech: environment["LITELLM_TTS_MODEL"] ?? MEDIA_DEFAULTS.speech,
    voice: environment["LITELLM_TTS_VOICE"] ?? MEDIA_DEFAULTS.voice,
    hasKey: !!(environment["LITELLM_MEDIA_KEY"] || environment["LITELLM_API_KEY"]),
  }
}

/** The gateway's root address for the media tools, which add `/v1` themselves. */
export function mediaBaseURL(baseURL: string) {
  return baseURL.replace(/\/v1\/?$/, "")
}
