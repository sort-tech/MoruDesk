import path from "node:path"

export type Channel = "local" | "dev" | "beta" | "prod"

const appNames: Record<Channel, string> = {
  local: "MoruDesk Dev",
  dev: "MoruDesk Dev",
  beta: "MoruDesk Beta",
  prod: "MoruDesk",
}

// MoruDesk: its own app ID, so it no longer shares the official OpenCode app's install folder, data folder and
// Windows taskbar identity. The Windows setup moves a MultiCode 1.0.x install over (resources/windows/installer.nsh).
const appIDs: Record<Channel, string> = {
  local: "ai.morudesk.desktop.dev",
  dev: "ai.morudesk.desktop.dev",
  beta: "ai.morudesk.desktop.beta",
  prod: "ai.morudesk.desktop",
}

// Unpackaged dev runs keep the dev profile directory (`appID`), but use a separate Windows
// AppUserModelID: Electron writes a Start Menu `Electron.lnk` with the active AUMID on the first
// toast, which would otherwise shadow the installed OpenCode Dev shortcut and route its toast
// clicks to bare `electron.exe`.
const LOCAL_APP_USER_MODEL_ID = "ai.morudesk.desktop.local"

export function resolveIdentity(channel: Channel, packaged: boolean) {
  return {
    appName: packaged ? appNames[channel] : "MoruDesk Dev",
    appID: packaged ? appIDs[channel] : "ai.morudesk.desktop.dev",
    appUserModelID: packaged ? appIDs[channel] : LOCAL_APP_USER_MODEL_ID,
  }
}

export function isCollidingDevShortcut(
  shortcut: { readonly appUserModelId?: string; readonly target: string },
  appUserModelID: string,
  execPath: string,
) {
  if (!shortcut.appUserModelId) return false

  if (shortcut.appUserModelId.toLowerCase() !== appUserModelID.toLowerCase()) return false

  return path.win32.normalize(shortcut.target).toLowerCase() !== path.win32.normalize(execPath).toLowerCase()
}
