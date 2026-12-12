// MultiCode: the right-click menu of a file path in an answer.
import { Show } from "solid-js"
import { Portal } from "solid-js/web"
import { Menu } from "@opencode/ui/menu"
import { writeClipboard } from "@opencode/session-ui/copy"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { showToast } from "@/shell/notifications/toast"

export type FileLinkMenuTarget = { path: string; x: number; y: number }

export function FileLinkMenu(props: {
  target: FileLinkMenuTarget | undefined
  /** The file is on this computer, so its folder can open. */
  local: boolean
  onOpen: (path: string) => void
  onReveal: (path: string) => void
  onClose: () => void
}) {
  const language = useLanguage()
  const platform = usePlatform()

  const reveal = () =>
    language.t(platform.os === "macos" ? "session.header.reveal.finder" : "session.header.reveal.fileExplorer")

  const copy = async (path: string) => {
    const written = await (
      platform.writeClipboardText ? platform.writeClipboardText(path).then(() => true) : writeClipboard(path)
    ).catch(() => false)

    showToast(
      written
        ? { variant: "success", icon: "circle-check", title: language.t("common.copied"), description: path }
        : { variant: "error", title: language.t("common.requestFailed") },
    )
  }

  return (
    <Menu
      modal={false}
      placement="bottom-start"
      gutter={2}
      open={!!props.target}
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      {/* Portaled so a transformed ancestor never offsets the fixed trigger. */}
      <Portal>
        <Menu.Trigger
          as="span"
          aria-hidden="true"
          disabled
          class="pointer-events-none fixed size-px"
          style={{ left: `${props.target?.x ?? 0}px`, top: `${props.target?.y ?? 0}px` }}
        />
      </Portal>
      <Menu.Portal>
        <Menu.Content onCloseAutoFocus={(event) => event.preventDefault()}>
          <Show when={props.target?.path}>
            {(path) => (
              <>
                <Menu.Item onSelect={() => props.onOpen(path())}>{language.t("common.open")}</Menu.Item>
                <Show when={props.local}>
                  <Menu.Item onSelect={() => props.onReveal(path())}>{reveal()}</Menu.Item>
                </Show>
                <Menu.Item onSelect={() => void copy(path())}>{language.t("session.location.copyPath")}</Menu.Item>
              </>
            )}
          </Show>
        </Menu.Content>
      </Menu.Portal>
    </Menu>
  )
}
