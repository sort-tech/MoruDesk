// MultiCode: change the LiteLLM gateway's address and API key from Settings > Providers.
// The address goes into the global config file; the key goes into OpenCode's own credential store, never a file.
import { Button } from "@opencode/ui/button"
import { TextInput } from "@opencode/ui/text-input"
import { createResource, createSignal, onCleanup, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { formatServerError } from "@/runtime/server/errors"
import { showToast } from "@/shell/notifications/toast"
import { DEFAULT_PROVIDER_ID, findGateway, MEDIA_SERVER, mediaBaseURL, normalizeBaseURL } from "./gateway-model"

export function SettingsGateway(props: { directory: string | undefined }) {
  const language = useLanguage()
  const sdk = useServerSDK()
  const data = useData()
  const location = () => (props.directory ? { directory: props.directory } : undefined)

  const [gateway, { refetch }] = createResource(async () => findGateway(await sdk.api.config.get()))

  onCleanup(sdk.event.on("config.updated", () => void refetch()))

  // Whether a key is already saved, to show it masked. The key itself never comes back to the app.
  const [saved, { refetch: refetchSaved }] = createResource(
    () => gateway()?.providerID ?? (gateway.loading ? undefined : DEFAULT_PROVIDER_ID),
    async (integrationID) => {
      const integration = await sdk.api.integration.get({ integrationID, location: location() }).catch(() => undefined)

      return !!integration?.data?.connections.some((item) => item.type === "credential")
    },
  )

  const [address, setAddress] = createSignal<string>()
  const [key, setKey] = createSignal("")
  const [saving, setSaving] = createSignal(false)

  const currentAddress = () => address() ?? gateway()?.baseURL ?? ""
  const providerID = () => gateway()?.providerID ?? DEFAULT_PROVIDER_ID
  const addressInvalid = () => address() !== undefined && !normalizeBaseURL(address()!)
  const changed = () => (address() !== undefined && address() !== gateway()?.baseURL) || key().trim().length > 0

  const save = async () => {
    if (saving() || !changed() || addressInvalid()) return
    setSaving(true)

    try {
      const next = address() === undefined ? undefined : normalizeBaseURL(address()!)

      if (next && next !== gateway()?.baseURL) {
        await sdk.api.experimental.config.update({ providerBaseURL: { providerID: providerID(), baseURL: next } })
      }

      const typedKey = key().trim()

      if (typedKey) {
        await sdk.api.integration.connect.key({ integrationID: providerID(), location: location(), key: typedKey })
        data.location.integration.invalidate(location())
      }

      // One key for everything: the image, video and speech tools run as their own process and cannot read the
      // credential store, so they get the same address and key in their environment. No-op without the media tools.
      const media: Record<string, string> = {}

      if (next && next !== gateway()?.baseURL) media["LITELLM_BASE_URL"] = mediaBaseURL(next)

      if (typedKey) media["LITELLM_MEDIA_KEY"] = typedKey

      if (Object.keys(media).length > 0) {
        await sdk.api.experimental.config.update({ mcpEnvironment: { server: MEDIA_SERVER, environment: media } })
      }

      setAddress(undefined)
      setKey("")
      await refetch()
      await refetchSaved()
      showToast({ variant: "success", title: language.t("multicode.gateway.saved") })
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

  return (
    <div class="settings-section" data-component="multicode-gateway-section">
      <h3 class="settings-section-title">{language.t("multicode.gateway.title")}</h3>
      <form
        class="flex flex-col gap-3 px-1"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <label class="flex flex-col gap-1">
          <span class="text-12-medium">{language.t("multicode.gateway.address")}</span>
          <TextInput
            value={currentAddress()}
            placeholder="http://192.168.0.3:4000"
            invalid={addressInvalid()}
            disabled={saving()}
            spellcheck={false}
            autocomplete="off"
            onInput={(event) => setAddress(event.currentTarget.value)}
          />
          <span class="text-11-regular text-v2-text-text-muted">
            {addressInvalid()
              ? language.t("multicode.gateway.address.invalid")
              : language.t("multicode.gateway.address.hint")}
          </span>
        </label>
        <label class="flex flex-col gap-1">
          <span class="text-12-medium">{language.t("multicode.gateway.key")}</span>
          <TextInput
            type="password"
            value={key()}
            placeholder={saved() || gateway()?.hasKey ? "**********" : language.t("multicode.gateway.key.placeholder")}
            disabled={saving()}
            autocomplete="off"
            onInput={(event) => setKey(event.currentTarget.value)}
          />
          <span class="text-11-regular text-v2-text-text-muted">
            {saved()
              ? `${language.t("multicode.gateway.key.saved")} `
              : gateway()?.hasKey
                ? `${language.t("multicode.gateway.key.config")} `
                : ""}
            {language.t("multicode.gateway.key.hint")}
          </span>
        </label>
        <div class="flex items-center gap-2">
          <Button
            type="submit"
            variant="neutral"
            size="normal"
            disabled={!changed() || addressInvalid() || saving()}
            style={
              !changed() || addressInvalid() || saving()
                ? undefined
                : {
                    "background-color": "light-dark(#1D2733, #F6F7F9)",
                    "border-color": "light-dark(#1D2733, #F6F7F9)",
                    color: "light-dark(#FFFFFF, #141C25)",
                  }
            }
          >
            {saving() ? language.t("common.saving") : language.t("common.save")}
          </Button>
          <Show when={!gateway.loading && !gateway()}>
            <span class="text-11-regular text-v2-text-text-muted">
              {language.t("multicode.gateway.missing", { provider: DEFAULT_PROVIDER_ID })}
            </span>
          </Show>
        </div>
      </form>
    </div>
  )
}
