// MultiCode: pure helpers for the LiteLLM gateway settings.
import type { ConfigEntry } from "@opencode/client/promise"

export const DEFAULT_PROVIDER_ID = "litellm"

type Gateway = { providerID: string; baseURL: string }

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

  return { providerID, baseURL: baseURL ?? "" }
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
