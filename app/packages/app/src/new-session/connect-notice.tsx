import { Button } from "@opencode/ui/button"
import { createMemo, createResource, onCleanup, Show } from "solid-js"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useSettingsDialog } from "@/settings/command"
import { findGateway } from "@/settings/providers/gateway-model"

// MoruDesk: shown under the composer only while the model in use is the gateway's and no key is saved for it, so the
// first message does not have to fail to say so.
export function NewSessionConnectNotice(props: { directory: string; providerID: string | undefined }) {
  const language = useLanguage()
  const sdk = useServerSDK()
  const integrations = useIntegrations(() => props.directory)
  const openSettings = useSettingsDialog("providers")

  const [gateway, { refetch }] = createResource(async () => findGateway(await sdk.api.config.get()))
  onCleanup(sdk.event.on("config.updated", () => void refetch()))

  const missing = createMemo(() => {
    const current = gateway.latest

    if (!current || current.hasKey || !integrations.ready()) return false

    if (props.providerID !== undefined && props.providerID !== current.providerID) return false

    return !integrations.list().some((item) => item.id === current.providerID && item.connections.length > 0)
  })

  return (
    <Show when={missing()}>
      <div
        role="status"
        data-component="multicode-connect-notice"
        class="flex items-center justify-between gap-3 rounded-[10px] border border-v2-border-border-base px-3 py-2 text-[13px] text-v2-text-text-base"
      >
        <span class="min-w-0">{language.t("multicode.connect.notice")}</span>
        <Button
          type="button"
          variant="neutral"
          size="small"
          class="shrink-0"
          style={{
            "background-color": "light-dark(#B45309, #E68A3E)",
            "border-color": "light-dark(#B45309, #E68A3E)",
            color: "light-dark(#FFFFFF, #141C25)",
          }}
          onClick={openSettings}
        >
          {language.t("multicode.problem.settings")}
        </Button>
      </div>
    </Show>
  )
}
