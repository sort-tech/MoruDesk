// MoruDesk: what a model call's failure means to the person at the PC. The app says it in their language and offers the
// settings for the ones they can fix there; the original text stays below for whoever has to look into it.
export type ProviderProblem = "unreachable" | "key" | "model" | "busy" | "slow" | "server" | "quota" | "other"

const KINDS: Readonly<Record<string, ProviderProblem>> = {
  "provider.transport": "unreachable",
  "provider.auth": "key",
  "provider.no-route": "model",
  "provider.rate-limit": "busy",
  "provider.timeout": "slow",
  "provider.internal": "server",
  "provider.quota": "quota",
}

/** The problem an error tells of, or undefined when its own text should show alone. */
export function providerProblem(error: { type: string; message: string } | undefined): ProviderProblem | undefined {
  // A limit or a filter has its own notice, and a message already in Korean needs no other.
  if (!error || /[가-힣]/.test(error.message)) return undefined

  return KINDS[error.type] ?? (error.type === "unknown" || error.type === "provider.unknown" ? "other" : undefined)
}

/** Optional, so a failure with no plain words of its own keeps its shape. */
export function problemOf(error: Parameters<typeof providerProblem>[0]) {
  const problem = providerProblem(error)

  return problem ? { problem } : {}
}
