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
import { DEFAULT_PROVIDER_ID, findGateway, normalizeBaseURL } from "./gateway-model"

export function SettingsGateway(props: { directory: string | undefined }) {
  const language = useLanguage()
  const sdk = useServerSDK()
  const data = useData()
  const location = () => (props.directory ? { directory: props.directory } : undefined)

  const [gateway, { refetch }] = createResource(async () => findGateway(await sdk.api.config.get()))

  onCleanup(sdk.event.on("config.updated", () => void refetch()))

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

      setAddress(undefined)
      setKey("")
      await refetch()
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
            placeholder={language.t("multicode.gateway.key.placeholder")}
            disabled={saving()}
            autocomplete="off"
            onInput={(event) => setKey(event.currentTarget.value)}
          />
          <span class="text-11-regular text-v2-text-text-muted">{language.t("multicode.gateway.key.hint")}</span>
        </label>
        <div class="flex items-center gap-2">
          <Button type="submit" variant="neutral" size="normal" disabled={!changed() || addressInvalid() || saving()}>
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
