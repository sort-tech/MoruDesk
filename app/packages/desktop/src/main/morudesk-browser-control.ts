// MoruDesk: sets up browser control from the app. See morudesk-browser-control-files.ts.
import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { app, net } from "electron"
import { browserControlState, lastLine } from "./morudesk-browser-control-files"

// The program comes from npm and the extension from the Chrome Web Store, so both must answer. A PC on an internal
// network may have the internet or not, so this asks instead of going by where the app was installed from.
const SOURCES = ["https://registry.npmjs.org/-/ping", "https://chromewebstore.google.com/"]

const ONLINE_MS = 5 * 60_000

const OFFLINE_MS = 10_000

// Long enough for a slow line, such as while the app downloads its own update.
const ANSWER_MS = 20_000

let running = false

let error: string | undefined

let checked: { at: number; online: Promise<boolean>; result?: boolean } | undefined

function script() {
  // MORUDESK_BROWSER_CONTROL_DIR lets a development run use a checkout's install-browser.ps1.
  const dir =
    process.env.MORUDESK_BROWSER_CONTROL_DIR ||
    (app.isPackaged ? path.join(process.resourcesPath, "browser-control") : undefined)

  const file = dir && path.join(dir, "install-browser.ps1")

  return process.platform === "win32" && file && existsSync(file) ? file : undefined
}

async function reachable(url: string) {
  return net.fetch(url, { method: "HEAD", signal: AbortSignal.timeout(ANSWER_MS) }).then(
    () => true,
    () => false,
  )
}

function online() {
  const age = checked ? Date.now() - checked.at : Infinity

  if (!checked || age > (checked.result === false ? OFFLINE_MS : ONLINE_MS)) {
    const next: NonNullable<typeof checked> = {
      at: Date.now(),
      online: Promise.all(SOURCES.map(reachable)).then((all) => (next.result = all.every(Boolean))),
    }

    checked = next
  }

  return checked.online
}

export async function browserControlStatus() {
  if (!script()) return { available: false, state: "off" as const, running: false, online: false }
  const home = os.homedir()

  const state = await browserControlState({
    home,
    configDir: path.join(process.env.XDG_CONFIG_HOME || path.join(home, ".config"), "opencode"),
    localAppData: process.env.LOCALAPPDATA ?? path.join(home, "AppData", "Local"),
  })

  const status = {
    available: true,
    state,
    running,
    // Nothing is left to download once it is ready, so a working setup makes no request.
    online: state === "ready" || running || (await online()),
  }

  return error ? { ...status, error } : status
}

/** Starts the setup and returns; the status says how far it is. A second call while it runs does nothing. */
export function installBrowserControl() {
  const file = script()

  if (!file || running) return
  running = true
  error = undefined
  let output = ""

  // Through -Command, so that the output is UTF-8 and a failure is its message alone.
  const command = `[Console]::OutputEncoding = [Text.Encoding]::UTF8; try { & $env:MORUDESK_SCRIPT } catch { Write-Output $_.Exception.Message; exit 1 }; exit 0`

  const child = spawn(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command],
    {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, MORUDESK_SCRIPT: file },
    },
  )

  const keep = (chunk: string) => {
    output = (output + chunk).slice(-4_000)
  }

  child.stdout.setEncoding("utf8").on("data", keep)
  child.stderr.setEncoding("utf8").on("data", keep)

  const end = (message?: string) => {
    if (!running) return
    running = false
    error = message
    // browse leaves a relay running that may have inherited these pipes.
    child.stdout.destroy()
    child.stderr.destroy()
    console.info("[morudesk] browser control setup", message ?? "done")
  }

  child.on("error", (cause) => end(cause.message))
  // `exit`, not `close`: the relay keeps the pipes open after PowerShell ends.
  child.on("exit", (code) => setTimeout(() => end(code === 0 ? undefined : (lastLine(output) ?? `exit ${code}`)), 200))
}
