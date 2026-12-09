// MultiCode: list the LiteLLM gateway's chat models from the gateway itself, so changing the address or key in
// Settings > Providers shows that gateway's models without editing opencode.json. Static `models` in the config
// stay as the fallback while the gateway can't be reached.
import { Effect, Schema } from "effect"
import { createLocalProviderPlugin } from "./local.js"

const Info = Schema.Struct({
  model_name: Schema.String,
  model_info: Schema.NullOr(
    Schema.Struct({
      mode: Schema.NullOr(Schema.String).pipe(Schema.optional),
      supports_function_calling: Schema.NullOr(Schema.Boolean).pipe(Schema.optional),
      supports_vision: Schema.NullOr(Schema.Boolean).pipe(Schema.optional),
      max_input_tokens: Schema.NullOr(Schema.Number).pipe(Schema.optional),
    }),
  ).pipe(Schema.optional),
})

const InfoResponse = Schema.Struct({ data: Schema.Array(Info) })
const ModelsResponse = Schema.Struct({ data: Schema.Array(Schema.Struct({ id: Schema.String })) })

type Discovered = {
  readonly id: string
  readonly tools?: boolean
  readonly vision?: boolean
  readonly context?: number
}

// Image, video, speech and embedding models are not chat models: the media tools call them by name.
const CHAT_MODES = new Set(["chat", "responses", "completion"])
const NON_CHAT_NAME = /image|video|tts|speech|audio|whisper|embed|rerank|moderation/i

export function chatModels(data: Schema.Schema.Type<typeof InfoResponse>["data"]): Discovered[] {
  const byID = new Map<string, Discovered>()

  for (const item of data) {
    const info = item.model_info ?? undefined
    const mode = info?.mode ?? undefined

    if (!item.model_name || byID.has(item.model_name)) continue
    if (mode ? !CHAT_MODES.has(mode) : NON_CHAT_NAME.test(item.model_name)) continue
    byID.set(item.model_name, {
      id: item.model_name,
      // LiteLLM only knows what the gateway config says; most gateway chat models are used with tools.
      tools: info?.supports_function_calling ?? true,
      vision: info?.supports_vision ?? undefined,
      context: typeof info?.max_input_tokens === "number" ? info.max_input_tokens : undefined,
    })
  }

  // The gateway's own order, so its first chat model becomes the default when the configured one is gone.
  return [...byID.values()]
}

export const make = createLocalProviderPlugin({
  id: "multicode.provider.litellm",
  providerID: "litellm",
  // Empty, as in the MultiCode opencode.json: the model bar shows just the model name.
  name: "",
  origin: "http://127.0.0.1:4000",
  discover: (client) =>
    client.getJson("/v1/model/info", InfoResponse).pipe(
      Effect.map((response) => chatModels(response.data)),
      // Older gateways or keys without /model/info: names only.
      Effect.catch(() =>
        client
          .getJson("/v1/models", ModelsResponse)
          .pipe(Effect.map((response) => chatModels(response.data.map((item) => ({ model_name: item.id }))))),
      ),
    ),
  model: (item) => ({ id: item.id, tools: item.tools, vision: item.vision, context: item.context }),
  replaceConfigured: true,
})

export const LiteLLMPlugin = make()
