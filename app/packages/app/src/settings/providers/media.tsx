// MultiCode: connect the gateway's image, video and speech models to the media tools from Settings > Providers.
// Model names and the voice go into the media MCP server's environment in the global config. The tools use the
// gateway's own key, which the gateway section above copies there when it is saved.
import { Button } from "@opencode/ui/button"
import { TextInput } from "@opencode/ui/text-input"
import { createResource, createSignal, For, onCleanup, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { showToast } from "@/shell/notifications/toast"
import { findGateway, findMedia, MEDIA_SERVER, MEDIA_VOICES, mediaBaseURL } from "./gateway-model"

type Draft = { image?: string; video?: string; speech?: string; voice?: string }

export function SettingsMedia() {
  const language = useLanguage()
  const sdk = useServerSDK()
  const [state, { refetch }] = createResource(async () => {
    const entries = await sdk.api.config.get()

    return { media: findMedia(entries), gateway: findGateway(entries) }
  })
  onCleanup(sdk.event.on("config.updated", () => void refetch()))
  const [draft, setDraft] = createStore<Draft>({})
  const [saving, setSaving] = createSignal(false)

  const media = () => state()?.media
  const value = (field: keyof Draft) => draft[field] ?? media()?.[field] ?? ""
  const changed = () =>
    (Object.keys(draft) as (keyof Draft)[]).some((field) => draft[field] !== undefined && draft[field] !== media()?.[field])

  const save = async () => {
    if (saving() || !changed() || !media()) return
    setSaving(true)

    try {
      const environment: Record<string, string | null> = {
        LITELLM_IMAGE_MODEL: value("image").trim() || null,
        LITELLM_VIDEO_MODEL: value("video").trim() || null,
        LITELLM_TTS_MODEL: value("speech").trim() || null,
        LITELLM_TTS_VOICE: value("voice") || null,
      }
      const baseURL = state()?.gateway?.baseURL

      if (baseURL) environment["LITELLM_BASE_URL"] = mediaBaseURL(baseURL)
      await sdk.api.experimental.config.update({ mcpEnvironment: { server: MEDIA_SERVER, environment } })
      setDraft({ image: undefined, video: undefined, speech: undefined, voice: undefined })
      await refetch()
      showToast({ variant: "success", title: language.t("multicode.media.saved") })
    } catch (error) {
      showToast({
        variant: "error",
        title: language.t("common.requestFailed"),
        description: formatServerError(error, language.t, language.t("common.requestFailed")),
      })
    } finally {
      setSaving(false)
    }
  }

  const ModelField = (field: "image" | "video" | "speech") => (
    <label class="flex min-w-0 flex-1 flex-col gap-1">
      <span class="text-12-medium">{language.t(`multicode.media.${field}`)}</span>
      <TextInput
        value={value(field)}
        placeholder={language.t("multicode.media.auto")}
        disabled={saving() || !media()}
        spellcheck={false}
        autocomplete="off"
        onInput={(event) => setDraft(field, event.currentTarget.value)}
      />
    </label>
  )

  return (
    <div class="settings-section" data-component="multicode-media-section">
      <h3 class="settings-section-title">{language.t("multicode.media.title")}</h3>
      <Show
        when={state.loading || media()}
        fallback={<p class="px-1 text-12-regular text-v2-text-text-muted">{language.t("multicode.media.missing")}</p>}
      >
        <form
          class="flex flex-col gap-3 px-1"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <span class="text-11-regular text-v2-text-text-muted">{language.t("multicode.media.description")}</span>
          <div class="flex flex-wrap gap-3">
            {ModelField("image")}
            {ModelField("video")}
            {ModelField("speech")}
          </div>
          <label class="flex flex-col gap-1">
            <span class="text-12-medium">{language.t("multicode.media.voice")}</span>
            <div class="flex flex-wrap gap-1" role="radiogroup">
              <For each={MEDIA_VOICES}>
                {(voice) => (
                  <Button
                    type="button"
                    role="radio"
                    aria-checked={value("voice") === voice}
                    variant={value("voice") === voice ? "neutral" : "ghost-muted"}
                    size="small"
                    disabled={saving() || !media()}
                    onClick={() => setDraft("voice", voice)}
                  >
                    {language.t(voice.startsWith("F") ? "multicode.media.voice.female" : "multicode.media.voice.male", {
                      n: voice.slice(1),
                    })}
                  </Button>
                )}
              </For>
            </div>
          </label>
          <span class="text-11-regular text-v2-text-text-muted">
            {language.t(media()?.hasKey || state()?.gateway?.hasKey ? "multicode.media.key.shared" : "multicode.media.key.none")}
          </span>
          <div class="flex items-center gap-2">
            <Button type="submit" variant="neutral" size="normal" disabled={!changed() || saving() || !media()}>
              {saving() ? language.t("common.saving") : language.t("common.save")}
            </Button>
          </div>
        </form>
      </Show>
    </div>
  )
}
