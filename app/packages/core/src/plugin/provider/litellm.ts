// MultiCode: list the LiteLLM gateway's chat models from the gateway itself, so changing the address or key in
// Settings > Providers shows that gateway's models without editing opencode.json. Static `models` in the config
// stay as the fallback while the gateway can't be reached.
import { define } from "@opencode/plugin/effect/plugin"
import type { Document, Entry } from "@opencode/schema/config"
import { Effect, Schema, Stream } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { Config } from "../../config.js"
import type { PluginInternal } from "../internal.js"
import { foldSettings } from "./configured.js"
import { activeCredential } from "./credential-settings.js"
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

  // The first chat model becomes the default when the configured one is gone: gemma4 models first, as the MoruDesk
  // default, then gpt-oss, the general gateway's (gb-) before others in each, then the gateway's own order.
  return preferGeneral([...byID.values()], (model) => model.id).sort((a, b) => preference(a) - preference(b))
}

// A name without a version (ygpa-gemma) is taken for gemma4; gemma3 and before are not preferred.
const PREFERRED = [/gemma(?![-_]?[123](?!\d))/i, /gpt-oss/i]

// The default has to use tools, so a model the gateway says can't is not preferred.
const preference = (model: Discovered) => {
  const index = model.tools === false ? -1 : PREFERRED.findIndex((name) => name.test(model.id))
  return index === -1 ? PREFERRED.length : index
}

// MultiCode: a gateway can serve the same models for several sites under name prefixes (gb-, sy-, ...); gb- is the
// general one, so its models are picked first when nothing else decides.
const GENERAL = /^gb[-_.]/i

/** The items with a general (gb-) name first, each group in its own order. */
export function preferGeneral<T>(items: readonly T[], name: (item: T) => string): T[] {
  return [...items.filter((item) => GENERAL.test(name(item))), ...items.filter((item) => !GENERAL.test(name(item)))]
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
  // Without a length from the gateway or the config, the session works one out (see `ContextLimit`).
  model: (item) => ({
    id: item.id,
    tools: item.tools,
    vision: item.vision,
    context: item.context,
    unknownContext: true,
  }),
  replaceConfigured: true,
})

export const LiteLLMPlugin = make()

// ---------------------------------------------------------------------------------------------------------------
// MultiCode: the image, video and speech tools (the `media` MCP server) call gateway models by name. When the
// gateway changes, fill in names the new gateway actually serves, so the tools work without editing them by hand.

export const MEDIA_SERVER = "media"

type InfoItem = Schema.Schema.Type<typeof InfoResponse>["data"][number]

const isChat = (item: InfoItem) => {
  const mode = item.model_info?.mode ?? undefined
  return mode ? CHAT_MODES.has(mode) : !NON_CHAT_NAME.test(item.model_name)
}

const ofKind =
  (mode: string, name: RegExp) =>
  (item: InfoItem): boolean => {
    const actual = item.model_info?.mode ?? undefined
    return actual ? actual === mode : name.test(item.model_name)
  }

// A chat model that reads pictures, when the gateway does not say: names of known vision families.
const VISION_NAME = /[-_.]vl\b|vision|llava|gemma-?[34]/i

export const MEDIA_FIELDS = {
  LITELLM_IMAGE_MODEL: ofKind("image_generation", /image/i),
  LITELLM_VIDEO_MODEL: ofKind("video_generation", /video/i),
  LITELLM_TTS_MODEL: ofKind("audio_speech", /tts|speech/i),
  // MultiCode: the media tools' read_image (scanned PDF pages, complex tables, photos) asks a chat model that sees.
  LITELLM_VISION_MODEL: (item: InfoItem): boolean =>
    isChat(item) && (item.model_info?.supports_vision ?? VISION_NAME.test(item.model_name)),
} as const

export type MediaVariable = keyof typeof MEDIA_FIELDS

/**
 * The media model names to change: a name the gateway serves for its kind stays, any other moves to the gateway's
 * first model of that kind (a general gb- one first), and a kind the gateway lacks is left alone. Empty when nothing
 * needs to change.
 */
export function pickMedia(
  data: Schema.Schema.Type<typeof InfoResponse>["data"],
  current: Readonly<Partial<Record<MediaVariable, string>>>,
): Partial<Record<MediaVariable, string>> {
  const changes: Partial<Record<MediaVariable, string>> = {}

  for (const [variable, matches] of Object.entries(MEDIA_FIELDS) as [
    MediaVariable,
    (typeof MEDIA_FIELDS)[MediaVariable],
  ][]) {
    const served = preferGeneral(
      data.filter((item) => item.model_name.length > 0 && matches(item)).map((item) => item.model_name),
      (name) => name,
    )
    const first = served[0]

    if (first === undefined || served.includes(current[variable] ?? "")) continue
    changes[variable] = first
  }

  return changes
}

/**
 * The gateway address and key the media tools lack. Saving the gateway in Settings gives them both, but only when
 * the media tools are already set up; a setup that added them later (or an install.cmd one) fills them in here.
 * Ones already there stay: the media tools may use their own gateway.
 */
export function mediaConnection(
  environment: Readonly<Record<string, string>>,
  baseURL: string,
  key: string | undefined,
): Record<string, string> {
  const changes: Record<string, string> = {}

  if (!environment["LITELLM_BASE_URL"]) changes["LITELLM_BASE_URL"] = baseURL.replace(/\/+$/, "").replace(/\/v1$/, "")

  if (!environment["LITELLM_MEDIA_KEY"] && !environment["LITELLM_API_KEY"] && key) changes["LITELLM_MEDIA_KEY"] = key

  return changes
}

function mediaEnvironment(entries: readonly Entry[]): Record<string, string> | undefined {
  const server = entries
    .filter((entry): entry is Document => entry.type === "document")
    .map((entry) => entry.info.mcp?.servers?.[MEDIA_SERVER])
    .findLast((item) => item !== undefined)

  if (!server) return undefined
  return (server.type === "local" ? server.environment : undefined) ?? {}
}

export function makeMedia() {
  return define({
    id: "multicode.provider.litellm.media",
    effect: Effect.fn(function* (ctx) {
      const http = HttpClient.filterStatusOk(yield* HttpClient.HttpClient)
      const config = yield* Config.Service
      const update = config.update

      if (!update) return
      // Only one check at a time; the update it makes reloads config and runs it again, which then changes nothing.
      let last = ""

      const sync = Effect.fn("LiteLLMMedia.sync")(function* () {
        const entries = yield* config.entries()
        const environment = mediaEnvironment(entries)
        const baseURL = foldSettings(entries, "litellm", undefined)?.["baseURL"]

        if (!environment || typeof baseURL !== "string" || !URL.canParse(baseURL)) return
        const active = yield* activeCredential(ctx, "litellm")
        const saved = active.credential?.type === "key" ? active.credential.key : undefined
        const connection = mediaConnection(environment, baseURL, saved)
        // The provider's own key counts too: an install that keeps it in LITELLM_API_KEY puts only
        // `{env:LITELLM_API_KEY}` in the config, which the config already resolved. It is only used to ask the gateway;
        // mediaConnection still copies just a saved key, so a key from the environment never lands in a file.
        const configured = foldSettings(entries, "litellm", undefined)?.["apiKey"]
        const key =
          saved ??
          environment["LITELLM_MEDIA_KEY"] ??
          environment["LITELLM_API_KEY"] ??
          (typeof configured === "string" && configured.length > 0 ? configured : undefined)
        const current = Object.fromEntries(Object.keys(MEDIA_FIELDS).map((name) => [name, environment[name]]))
        const state = JSON.stringify([baseURL, key, current, connection])

        if (state === last) return
        last = state
        const url = `${baseURL.replace(/\/+$/, "").replace(/\/v1$/, "")}/v1/model/info`
        const request = HttpClientRequest.get(url).pipe(HttpClientRequest.acceptJson)
        const models = yield* http.execute(key ? HttpClientRequest.bearerToken(request, key) : request).pipe(
          Effect.flatMap(HttpClientResponse.schemaBodyJson(InfoResponse)),
          Effect.timeout("15 seconds"),
          Effect.map((response) => pickMedia(response.data, current)),
          // The address and key still go in when the gateway can't be asked; the models wait for the next check.
          Effect.catchCause((cause) =>
            Object.keys(connection).length > 0
              ? Effect.logWarning("failed to check the gateway's media models", { cause }).pipe(
                  Effect.as({} as Record<string, string>),
                )
              : Effect.failCause(cause),
          ),
        )
        const changes = { ...connection, ...models }

        if (Object.keys(changes).length === 0) return
        yield* Effect.logInfo("filled in the media tools' gateway settings", { baseURL, fields: Object.keys(changes) })
        yield* update({ mcpEnvironment: { server: MEDIA_SERVER, environment: changes } })
      })

      const attempt = sync().pipe(
        Effect.catchCause((cause) => {
          last = ""
          return Effect.logWarning("failed to check the gateway's media models", { cause })
        }),
      )

      yield* Effect.forkScoped(attempt, { startImmediately: true })
      yield* ctx.event.subscribe({ types: ["config.updated"] }).pipe(
        Stream.runForEach(() => attempt),
        Effect.forkScoped({ startImmediately: true }),
      )
    }),
  } satisfies PluginInternal.InternalPlugin)
}

export const LiteLLMMediaPlugin = makeMedia()
