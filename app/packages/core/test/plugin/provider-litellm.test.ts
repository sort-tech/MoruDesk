import { Bus } from "@opencode/core/bus"
import { Config } from "@opencode/core/config"
import { ConfigNormalize } from "@opencode/core/config/normalize"
import { ConfigProviderPlugin } from "@opencode/core/config/plugin/provider"
import { Model } from "@opencode/core/model"
import { Plugin } from "@opencode/core/plugin"
import { PluginHost } from "@opencode/core/plugin/host"
import { chatModels, make, makeMedia, mediaConnection, pickMedia } from "@opencode/core/plugin/provider/litellm"
import { Provider } from "@opencode/core/provider"
import { Document, Event, Info } from "@opencode/schema/config"
import { describe, expect, test } from "bun:test"
import { Duration, Effect, Layer, Schema } from "effect"
import { eventually } from "../lib/eventually"
import { testEffect } from "../lib/effect"
import { PluginTestLayer } from "./fixture"

const it = testEffect(Layer.merge(PluginTestLayer, Config.testLayer()))
const decode = Schema.decodeUnknownSync(Info)
const providerID = Provider.ID.make("litellm")

const addPlugin = Effect.fn(function* (origin: string, interval: Duration.Input = "1 hour") {
  const plugin = yield* Plugin.Service
  const host = yield* PluginHost.make(plugin, "test")
  yield* make(origin, interval).effect(host)
})

const info = (model_name: string, model_info: Record<string, unknown> = {}) => ({ model_name, model_info })

// What a LiteLLM gateway with chat, image, video and speech models answers on /v1/model/info.
const gateway = (prefix: string) => [
  info(`${prefix}-qwen3.8`, { mode: null, supports_function_calling: true }),
  info(`${prefix}-qwen3-vl`, { mode: null, supports_function_calling: true, supports_vision: true }),
  info(`${prefix}-image`, { mode: "image_generation" }),
  info(`${prefix}-video`, { mode: "video_generation" }),
  info(`${prefix}-tts`, { mode: "audio_speech" }),
]

describe("LiteLLMPlugin", () => {
  test("keeps chat models only", () => {
    expect(chatModels(gateway("gb"))).toEqual([
      { id: "gb-qwen3.8", tools: true, vision: undefined, context: undefined },
      { id: "gb-qwen3-vl", tools: true, vision: true, context: undefined },
    ])
    // Without a mode, names decide.
    expect(chatModels([{ model_name: "sy-gemma" }, { model_name: "sy-image" }, { model_name: "sy-tts" }])).toEqual([
      { id: "sy-gemma", tools: true, vision: undefined, context: undefined },
    ])
    expect(chatModels([info("a", { mode: "chat", supports_function_calling: false, max_input_tokens: 8192 })])).toEqual(
      [{ id: "a", tools: false, vision: undefined, context: 8192 }],
    )
  })

  test("puts gemma4 models first, then gpt-oss, so one becomes the default", () => {
    const ids = chatModels([
      info("exaone3.5-32b", { mode: "chat" }),
      info("solar-open-100b", { mode: "chat" }),
      info("gpt-oss-120b", { mode: "chat" }),
      info("granite-embedding-278m", { mode: "embedding" }),
      info("ygpa-gpt-oss", { mode: "chat" }),
      info("gemma4-31b", { mode: "chat" }),
    ]).map((model) => model.id)
    expect(ids).toEqual(["gemma4-31b", "gpt-oss-120b", "ygpa-gpt-oss", "exaone3.5-32b", "solar-open-100b"])
  })

  test("prefers gemma4 under any of its names, not older gemma or one that can't use tools", () => {
    const first = (...names: string[]) => chatModels(["exaone", "gpt-oss", ...names].map((name) => info(name)))[0]?.id
    for (const name of ["gemma4", "gemma4:31b", "gemma-4-31b-it", "google/gemma_4", "ygpa-gemma", "gemma-27b"])
      expect(first(name)).toBe(name)
    for (const name of ["gemma3-27b", "gemma-3n-e4b", "gemma2:9b", "gemma-3", "embeddinggemma"])
      expect(first(name)).toBe("gpt-oss")
    expect(chatModels([info("gemma4", { supports_function_calling: false }), info("gpt-oss")])[0]?.id).toBe("gpt-oss")
  })

  test("puts the general gateway's (gb-) models before other sites' when names share a gateway", () => {
    const ids = chatModels([
      info("sy-gpt-oss", { mode: "chat" }),
      info("sy-gemma", { mode: "chat" }),
      info("gb-qwen3.8", { mode: "chat" }),
      info("gb-gpt-oss", { mode: "chat" }),
    ]).map((model) => model.id)
    expect(ids).toEqual(["sy-gemma", "gb-gpt-oss", "sy-gpt-oss", "gb-qwen3.8"])
    expect(pickMedia([...gateway("sy"), ...gateway("gb")], {})).toEqual({
      LITELLM_IMAGE_MODEL: "gb-image",
      LITELLM_VIDEO_MODEL: "gb-video",
      LITELLM_TTS_MODEL: "gb-tts",
      LITELLM_VISION_MODEL: "gb-qwen3-vl",
    })
    // A served name stays, gb- or not.
    expect(pickMedia([...gateway("sy"), ...gateway("gb")], { LITELLM_IMAGE_MODEL: "sy-image" })).not.toHaveProperty(
      "LITELLM_IMAGE_MODEL",
    )
  })

  it.live(
    "shows the new gateway's chat models after its address and key are saved",
    () =>
      Effect.acquireUseRelease(
        Effect.sync(() => {
          const requests: { path: string; authorization: string | null }[] = []
          const serve = (prefix: string, modelInfo: boolean) =>
            Bun.serve({
              port: 0,
              fetch: (request) => {
                const path = new URL(request.url).pathname
                requests.push({ path, authorization: request.headers.get("authorization") })
                if (path === "/v1/model/info" && modelInfo) return Response.json({ data: gateway(prefix) })
                if (path === "/v1/models")
                  return Response.json({ data: gateway(prefix).map((item) => ({ id: item.model_name })) })
                return new Response(null, { status: 404 })
              },
            })
          return { requests, old: serve("sy", false), next: serve("gb", true) }
        }),
        ({ requests, old, next }) =>
          Effect.gen(function* () {
            const bus = yield* Bus.Service
            const providers = yield* Provider.Service
            const modelState = yield* Model.Service
            const config = yield* Config.Test

            // An older gateway without /model/info: names from /v1/models, media names left out.
            yield* config.setEntries([configuration({ baseURL: `${old.url.origin}/v1`, apiKey: "old-key" })])
            yield* addPlugin("http://127.0.0.1:9")
            yield* eventually(modelState.get(providerID, Model.ID.make("sy-qwen3.8")), (model) => model !== undefined)
            expect(yield* modelState.get(providerID, Model.ID.make("sy-image"))).toBeUndefined()

            // Saving another address and key in Settings updates the config: the list follows without a restart.
            yield* config.setEntries([configuration({ baseURL: `${next.url.origin}/v1`, apiKey: "new-key" })])
            yield* bus.publish(Event.Updated, {})
            const vision = yield* eventually(
              modelState.get(providerID, Model.ID.make("gb-qwen3-vl")),
              (model) => model !== undefined,
            )
            expect(vision).toMatchObject({ capabilities: { tools: true, input: ["text", "image"], output: ["text"] } })
            expect(yield* modelState.get(providerID, Model.ID.make("gb-qwen3.8"))).toBeDefined()
            expect(yield* modelState.get(providerID, Model.ID.make("sy-qwen3.8"))).toBeUndefined()
            for (const media of ["gb-image", "gb-video", "gb-tts"])
              expect(yield* modelState.get(providerID, Model.ID.make(media))).toBeUndefined()
            expect(requests).toContainEqual({ path: "/v1/model/info", authorization: "Bearer new-key" })
            expect((yield* providers.get(providerID))?.settings).toEqual({
              baseURL: `${next.url.origin}/v1`,
              provider: "litellm",
              apiKey: "new-key",
            })
          }),
        ({ old, next }) => Effect.promise(() => Promise.all([old.stop(true), next.stop(true)])),
      ),
    10_000,
  )
})

describe("LiteLLMPlugin with the MultiCode opencode.json", () => {
  it.live(
    "replaces the static models and moves the default to the gateway's first chat model",
    () =>
      Effect.acquireUseRelease(
        Effect.sync(() =>
          Bun.serve({
            port: 0,
            fetch: (request) =>
              new URL(request.url).pathname === "/v1/model/info"
                ? Response.json({ data: gateway("gb") })
                : new Response(null, { status: 404 }),
          }),
        ),
        (server) =>
          Effect.gen(function* () {
            const modelState = yield* Model.Service
            const config = yield* Config.Test
            // The v1 file the installer writes, pointed at a gateway that serves other models.
            const result = ConfigNormalize.normalize({
              provider: {
                litellm: {
                  npm: "@ai-sdk/openai-compatible",
                  name: "",
                  options: { baseURL: `${server.url.origin}/v1`, apiKey: "key" },
                  models: {
                    "sy-gpt-oss": { name: "sy-gpt-oss", tool_call: true },
                    "sy-gemma": { name: "sy-gemma" },
                    "gb-qwen3-vl": { name: "gb-qwen3-vl", limit: { context: 65536, output: 16000 } },
                  },
                },
              },
              model: "litellm/sy-gpt-oss",
            })
            if (result.type !== "normalized") throw new Error("Expected normalized config")
            yield* config.setEntries([new Document({ type: "document", info: decode(result.encoded) })])

            const plugin = yield* Plugin.Service
            const host = yield* PluginHost.make(plugin, "test")
            yield* ConfigProviderPlugin.Plugin.effect(host)
            // Before discovery the static models are what there is.
            expect(yield* modelState.get(providerID, Model.ID.make("sy-gpt-oss"))).toBeDefined()
            yield* make("http://127.0.0.1:9").effect(host)

            yield* eventually(modelState.get(providerID, Model.ID.make("gb-qwen3.8")), (model) => model !== undefined)
            expect(yield* modelState.get(providerID, Model.ID.make("sy-gpt-oss"))).toBeUndefined()
            expect(yield* modelState.get(providerID, Model.ID.make("sy-gemma"))).toBeUndefined()
            expect((yield* modelState.default())?.id).toBe(Model.ID.make("gb-qwen3.8"))
            // Effort levels, as the configured sy-* models had, so the composer's effort menu stays.
            const discovered = yield* modelState.get(providerID, Model.ID.make("gb-qwen3.8"))
            expect(discovered?.variants.map((variant) => String(variant.id))).toEqual(["low", "medium", "high"])
            // Neither the gateway nor the config gives this one a length: 0, not a made-up 200k. The config's own stays.
            expect(discovered?.limit).toEqual({ context: 0, output: 32_000 })
            const configured = yield* modelState.get(providerID, Model.ID.make("gb-qwen3-vl"))
            expect(configured?.limit).toEqual({ context: 65_536, output: 16_000 })
          }),
        (server) => Effect.promise(() => server.stop(true)),
      ),
    10_000,
  )
})

describe("LiteLLM media models", () => {
  test("fills in the gateway address and key the media tools lack, and keeps ones they have", () => {
    expect(mediaConnection({}, "http://gw:4000/v1/", "k")).toEqual({
      LITELLM_BASE_URL: "http://gw:4000",
      LITELLM_MEDIA_KEY: "k",
    })
    expect(mediaConnection({ LITELLM_BASE_URL: "http://other", LITELLM_MEDIA_KEY: "mine" }, "http://gw", "k")).toEqual(
      {},
    )
    expect(mediaConnection({ LITELLM_API_KEY: "env" }, "http://gw", "k")).toEqual({ LITELLM_BASE_URL: "http://gw" })
    expect(mediaConnection({}, "http://gw", undefined)).toEqual({ LITELLM_BASE_URL: "http://gw" })
  })

  test("keeps served names and replaces the rest by kind", () => {
    const data = gateway("gb")
    expect(
      pickMedia(data, {
        LITELLM_IMAGE_MODEL: "sy-image",
        LITELLM_VIDEO_MODEL: "gb-video",
        LITELLM_TTS_MODEL: undefined,
        LITELLM_VISION_MODEL: "gb-qwen3-vl",
      }),
    ).toEqual({ LITELLM_IMAGE_MODEL: "gb-image", LITELLM_TTS_MODEL: "gb-tts" })
    expect(
      pickMedia(data, {
        LITELLM_IMAGE_MODEL: "gb-image",
        LITELLM_VIDEO_MODEL: "gb-video",
        LITELLM_TTS_MODEL: "gb-tts",
        LITELLM_VISION_MODEL: "gb-qwen3-vl",
      }),
    ).toEqual({})
    // No mode: names decide. A kind the gateway lacks is left alone.
    expect(
      pickMedia([{ model_name: "chat" }, { model_name: "new-image" }], {
        LITELLM_IMAGE_MODEL: "old",
        LITELLM_TTS_MODEL: "x",
      }),
    ).toEqual({
      LITELLM_IMAGE_MODEL: "new-image",
    })
  })

  test("picks a chat model that sees pictures for read_image", () => {
    // The gateway says which models see; text-only chat, image generation and speech never qualify.
    expect(pickMedia(gateway("gb"), {})["LITELLM_VISION_MODEL"]).toBe("gb-qwen3-vl")
    expect(
      pickMedia(
        [
          info("gpt-oss-120b", { mode: "chat", supports_vision: false }),
          info("gemma4-31b", { mode: "chat", supports_vision: true }),
        ],
        {},
      )["LITELLM_VISION_MODEL"],
    ).toBe("gemma4-31b")
    // Without that, known vision names; an explicit false wins over the name.
    expect(pickMedia([{ model_name: "gpt-oss" }, { model_name: "gemma4-31b" }], {})["LITELLM_VISION_MODEL"]).toBe(
      "gemma4-31b",
    )
    expect(
      pickMedia([info("gemma4-31b", { mode: "chat", supports_vision: false })], {})["LITELLM_VISION_MODEL"],
    ).toBeUndefined()
    expect(pickMedia([info("flux-image", { mode: "image_generation" })], {})["LITELLM_VISION_MODEL"]).toBeUndefined()
  })

  it.live(
    "writes the gateway's media models into the media server's environment",
    () =>
      Effect.acquireUseRelease(
        Effect.sync(() => {
          const auth: (string | null)[] = []
          return {
            auth,
            server: Bun.serve({
              port: 0,
              fetch: (request) => {
                auth.push(request.headers.get("authorization"))
                return new URL(request.url).pathname === "/v1/model/info"
                  ? Response.json({ data: gateway("gb") })
                  : new Response(null, { status: 404 })
              },
            }),
          }
        }),
        ({ auth, server }) =>
          Effect.gen(function* () {
            const config = yield* Config.Test
            const result = ConfigNormalize.normalize({
              provider: {
                litellm: { npm: "@ai-sdk/openai-compatible", options: { baseURL: `${server.url.origin}/v1` } },
              },
              mcp: {
                media: {
                  type: "local",
                  command: ["python3", "media-mcp.py"],
                  environment: {
                    LITELLM_IMAGE_MODEL: "sy-image",
                    LITELLM_VIDEO_MODEL: "sy-video",
                    LITELLM_TTS_MODEL: "sy-tts",
                    LITELLM_TTS_VOICE: "M2",
                    LITELLM_MEDIA_KEY: "media-key",
                  },
                },
              },
            })
            if (result.type !== "normalized") throw new Error("Expected normalized config")
            yield* config.setEntries([new Document({ type: "document", info: decode(result.encoded) })])
            const patches: unknown[] = []
            const plugin = yield* Plugin.Service
            const host = yield* PluginHost.make(plugin, "test")
            yield* makeMedia()
              .effect(host)
              .pipe(
                Effect.provideService(Config.Service, {
                  ...config,
                  update: (patch) => Effect.sync(() => void patches.push(patch)),
                }),
              )
            yield* eventually(
              Effect.sync(() => patches.length),
              (count) => count > 0,
            )
            expect(patches).toEqual([
              {
                mcpEnvironment: {
                  server: "media",
                  environment: {
                    // The media server had no address: it gets the gateway's along with the models.
                    LITELLM_BASE_URL: server.url.origin,
                    LITELLM_IMAGE_MODEL: "gb-image",
                    LITELLM_VIDEO_MODEL: "gb-video",
                    LITELLM_TTS_MODEL: "gb-tts",
                    LITELLM_VISION_MODEL: "gb-qwen3-vl",
                  },
                },
              },
            ])
            expect(auth).toContain("Bearer media-key")
          }),
        ({ server }) => Effect.promise(() => server.stop(true)),
      ),
    10_000,
  )
})

function configuration(settings: { baseURL?: string; apiKey?: string }) {
  return new Document({ type: "document", info: decode({ providers: { litellm: { settings } } }) })
}
