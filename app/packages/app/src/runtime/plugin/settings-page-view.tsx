import { For } from "solid-js"
import { SettingsPanel } from "@/settings/navigation"
import { useSettingsSurface } from "@/settings/surface"
import { BrowserControlSettings } from "@/browser-control/settings"
import { Contribution } from "./render"
import { SettingsLead } from "./ui"

/** One settings panel per plugin page; the tab value is the SettingsPage id. */
export function PluginSettingsPages() {
  const surface = useSettingsSurface()

  return (
    <For each={surface.plugins.pages()}>
      {(item) => (
        <SettingsPanel value={item.value.id}>
          <SettingsLead.Provider value={item.value.id === "browser" ? BrowserControlSettings : undefined}>
            <Contribution plugin={item.plugin}>
              {() =>
                item.value.render({
                  get target() {
                    const view = surface.view()

                    return view.tab === item.value.id ? view.target : undefined
                  },
                })
              }
            </Contribution>
          </SettingsLead.Provider>
        </SettingsPanel>
      )}
    </For>
  )
}

/**
 * Plugin sections on a host settings page, in contribution order; with `section`, the plugin rows placed in
 * that host section, rendered where the host lists them.
 */
export function PluginSettingsSections(props: { page: "general" | "servers"; section?: "general" }) {
  const surface = useSettingsSurface()

  return (
    <For each={surface.plugins.sections(props.page, props.section)}>
      {(item) => (
        <Contribution plugin={item.plugin}>
          {() =>
            item.value.render({
              get target() {
                return surface.view().target
              },
            })
          }
        </Contribution>
      )}
    </For>
  )
}
