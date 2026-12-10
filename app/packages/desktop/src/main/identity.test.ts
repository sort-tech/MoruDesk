import { expect, test } from "bun:test"
import { isCollidingDevShortcut, resolveIdentity } from "./identity"

test.each([
  {
    channel: "dev",
    packaged: true,
    appName: "MoruDesk Dev",
    appID: "ai.morudesk.desktop.dev",
    appUserModelID: "ai.morudesk.desktop.dev",
  },
  {
    channel: "beta",
    packaged: true,
    appName: "MoruDesk Beta",
    appID: "ai.morudesk.desktop.beta",
    appUserModelID: "ai.morudesk.desktop.beta",
  },
  {
    channel: "prod",
    packaged: true,
    appName: "MoruDesk",
    appID: "ai.morudesk.desktop",
    appUserModelID: "ai.morudesk.desktop",
  },
  {
    channel: "local",
    packaged: false,
    appName: "MoruDesk Dev",
    appID: "ai.morudesk.desktop.dev",
    appUserModelID: "ai.morudesk.desktop.local",
  },
  {
    channel: "dev",
    packaged: false,
    appName: "MoruDesk Dev",
    appID: "ai.morudesk.desktop.dev",
    appUserModelID: "ai.morudesk.desktop.local",
  },
] as const)(
  "identity for $channel (packaged=$packaged) isolates unpackaged AUMID from installed channels",
  ({ channel, packaged, appName, appID, appUserModelID }) => {
    expect(resolveIdentity(channel, packaged)).toEqual({ appName, appID, appUserModelID })
  },
)

const installedExe = "C:\\Users\\user\\AppData\\Local\\Programs\\ai.morudesk.desktop.dev\\OpenCode Dev.exe"

const devElectron = "D:\\repo\\node_modules\\electron\\dist\\electron.exe"

test.each([
  {
    name: "unpackaged Electron.lnk claiming the installed dev AUMID",
    shortcut: { appUserModelId: "ai.morudesk.desktop.dev", target: devElectron },
    expected: true,
  },
  {
    name: "case-insensitive AUMID match",
    shortcut: { appUserModelId: "AI.MoruDesk.Desktop.Dev", target: devElectron },
    expected: true,
  },
  {
    name: "unpackaged Electron.lnk with the isolated local AUMID",
    shortcut: { appUserModelId: "ai.morudesk.desktop.local", target: devElectron },
    expected: false,
  },
  {
    name: "unrelated app shortcut",
    shortcut: { appUserModelId: "com.example.other", target: devElectron },
    expected: false,
  },
  {
    name: "shortcut without an AUMID",
    shortcut: { target: devElectron },
    expected: false,
  },
  {
    name: "shortcut targeting the installed executable itself",
    shortcut: { appUserModelId: "ai.morudesk.desktop.dev", target: installedExe.toLowerCase() },
    expected: false,
  },
])("isCollidingDevShortcut returns $expected for $name", ({ shortcut, expected }) => {
  expect(isCollidingDevShortcut(shortcut, "ai.morudesk.desktop.dev", installedExe)).toBe(expected)
})
