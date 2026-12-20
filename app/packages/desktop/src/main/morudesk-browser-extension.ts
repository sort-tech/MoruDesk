// MoruDesk: keeps the browser extension's folder in step with the app. The person added the folder
// %LOCALAPPDATA%\MoruDesk\browser-extension to their browser once (install-browser.ps1); each app update ships a new copy
// in resources\browser-control\extension, and the browser loads it the next time it starts.
import { cpSync, existsSync, readFileSync, rmSync } from "node:fs"
import path from "node:path"
import { app } from "electron"
import { EXTENSION, extensionFolder, extensionOutdated, manifestVersion } from "./morudesk-browser-control-files"

const read = (file: string) => {
  try {
    return readFileSync(file, "utf8")
  } catch {
    return undefined
  }
}

// Synchronous and cheap (two small files), before the CLI starts: browse, which it runs, reads the variable.
export function prepareBrowserExtension() {
  if (process.platform !== "win32") return
  // browse accepts this extension, and opens its pairing page in it, only with this set.
  process.env.OPENCODE_BROWSER_STORE_ID ||= EXTENSION
  const local = process.env.LOCALAPPDATA

  if (!app.isPackaged || !local) return
  const bundled = path.join(process.resourcesPath, "browser-control", "extension")
  const installed = extensionFolder(local)

  if (!existsSync(installed)) return
  const from = manifestVersion(read(path.join(bundled, "manifest.json")))

  if (!extensionOutdated(from, manifestVersion(read(path.join(installed, "manifest.json"))))) return
  try {
    // The folder itself stays: the browser knows the extension by this path.
    rmSync(path.join(installed, "assets"), { recursive: true, force: true })
    cpSync(bundled, installed, { recursive: true, force: true })
    console.info("[morudesk] browser extension updated to", from)
  } catch (error) {
    console.warn("[morudesk] could not update the browser extension", error)
  }
}
