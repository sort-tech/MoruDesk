import { Show } from "solid-js"
import { Button } from "@opencode/ui/button"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import { createBrowserControl } from "./status"

/** MoruDesk: the first section of Settings > Browser, gone once browser control is set up. */
export function BrowserControlSettings() {
  const language = useLanguage()
  const control = createBrowserControl(usePlatform().browserControl, () => true)

  const pending = () => {
    const view = control.view()

    return view === "ready" ? undefined : view
  }

  return (
    <Show when={pending()}>
      {(view) => (
        <section class="settings-section" data-action="settings-browser-control">
          <SettingsList>
            <SettingsRow
              title={language.t("morudesk.browserControl.title")}
              description={
                <span role="status">
                  {language.t(`morudesk.browserControl.${view()}`)}
                  <Show when={control.detail()}>{(detail) => <span class="block select-text">{detail()}</span>}</Show>
                </span>
              }
            >
              <Show when={control.action()}>
                {(action) => (
                  <Button
                    type="button"
                    variant="neutral"
                    size="small"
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
            </SettingsRow>
          </SettingsList>
        </section>
      )}
    </Show>
  )
}
