// MultiCode: the setup ships MultiCode's configuration in resources/config (the MultiCode repository's config/
// folder: instructions, commands, skills and the media tool). Before the CLI starts, this puts it in OpenCode's global
// config folder and registers the media tool, so the commands, task cards and image, video and speech tools work
// with the setup alone. Files someone changed stay as they are (see multicode-config-files.ts).
import { existsSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { app } from "electron"
import { deployConfig, registerMedia } from "./multicode-config-files"

function python() {
  // The portable Python of the Windows setup (multicode-python.ts); elsewhere the system's.
  const bundled = path.join(process.resourcesPath, "python", "python.exe")
  if (process.platform === "win32" && app.isPackaged && existsSync(bundled)) return bundled
  return process.platform === "win32" ? "python" : "python3"
}

// Synchronous: a few dozen small files, read and compared, written only when they changed.
export function prepareConfig() {
  // MULTICODE_CONFIG_SOURCE lets a development run use a checkout's config/ folder.
  const source =
    process.env.MULTICODE_CONFIG_SOURCE || (app.isPackaged ? path.join(process.resourcesPath, "config") : undefined)
  if (!source || !existsSync(source)) return
  const home = os.homedir()
  const target = path.join(process.env.XDG_CONFIG_HOME || path.join(home, ".config"), "opencode")

  try {
    const actions = deployConfig(source, target)
    if (actions.length > 0) console.info("[multicode] config", actions)
    registerMedia(target, python())
  } catch (error) {
    console.warn("[multicode] could not set up the MultiCode config", error)
  }
}
