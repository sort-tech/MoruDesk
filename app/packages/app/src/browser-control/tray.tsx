import { Show } from "solid-js"
import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { Grow } from "@/session/composer/spring-height"
import type { browserControlRequest } from "./intent"
import { createBrowserControlOffer } from "./status"

/**
 * MoruDesk: above the message box, when the last request needs the person's own Chrome or Edge and browser control is
 * not set up: the button that sets it up, how far that is, and when to send the request again.
 */
export function BrowserControlTray(props: { messages: Parameters<typeof browserControlRequest>[0] }) {
  const language = useLanguage()
  const control = createBrowserControlOffer(usePlatform().browserControl, () => props.messages)

  const text = () => {
    const view = control.view()

    if (!view) return ""

    return view === "off" || view === "ready"
      ? language.t(`morudesk.browserControl.tray.${view}`)
      : language.t(`morudesk.browserControl.${view}`)
  }

  return (
    <Grow when={control.view()} fade class="relative z-0">
      {() => (
        <div
          data-component="morudesk-browser-control-tray"
          role="status"
          class="relative z-0 -mb-3 flex items-center gap-2.5 rounded-xl bg-v2-background-bg-base ps-3 pe-1.5 pt-1.5 pb-[18px] shadow-[inset_0_0_0_0.5px_var(--v2-border-border-base)]"
        >
          <div
            class="min-w-0 flex-1 break-keep text-[13px] font-[440] leading-[var(--line-height-compact)] text-v2-text-text-base"
            title={control.detail()}
          >
            {text()}
          </div>
          <div class="flex shrink-0 items-center gap-1">
            <Show when={control.action()}>
              {(action) => (
                <Button
                  type="button"
                  size="small"
                  variant="contrast"
                  class="![font-weight:530]"
                  style={{
                    "background-color": "light-dark(#B45309, #E68A3E)",
                    "border-color": "light-dark(#B45309, #E68A3E)",
                    color: "light-dark(#FFFFFF, #141C25)",
                  }}
                  onClick={control.install}
                >
                  {language.t(`morudesk.browserControl.${action()}`)}
                </Button>
              )}
            </Show>
            <IconButton
              type="button"
              size="small"
              variant="ghost-muted"
              icon={<Icon name="close" />}
              aria-label={language.t("common.dismiss")}
              onClick={control.close}
            />
          </div>
        </div>
      )}
    </Grow>
  )
}
