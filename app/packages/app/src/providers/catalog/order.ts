// One order for every list that ranks providers: the Popular sections in Settings and the connect dialog, and
// the model pickers.
export const popularProviders = [
  "google-ai-plan",
  "openai",
  "anthropic",
  "claude-agent",
  "github-copilot",
  "google",
  "openrouter",
  "vercel",
]

// MultiCode: models come from the company's LiteLLM gateway, so OpenCode's own services (Zen and Go) are not offered
// to connect. Hidden from the Popular lists, the connect dialog and the connected providers.
export const hiddenProviders: ReadonlySet<string> = new Set(["opencode", "opencode-go"])
