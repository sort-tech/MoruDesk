// MoruDesk: browser control lets the AI work in the person's own Chrome or Edge through the open source `browse`
// program. install-browser.ps1 (the MoruDesk repository's, shipped in resources/browser-control) sets it up; this reads
// how far that got. Node only, no Electron, so tests can run it on temporary folders.
import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import path from "node:path"

/**
 * - `off`: the program is missing, or opencode.json does not name it.
 * - `extension`: the program is there, but the Chrome or Edge profile in use does not have its extension.
 * - `ready`: both are there.
 */
export type BrowserControlState = "off" | "extension" | "ready"

/**
 * The MoruDesk browser extension (browse's, renamed: the repository's browser-extension/build.py). Its manifest key fixes
 * this id on every PC, as in install-browser.ps1. browse trusts it through OPENCODE_BROWSER_STORE_ID.
 */
export const EXTENSION = "kaphjpleglnogppghlofghngmenphkbb"

/** Where install-browser.ps1 puts the extension's folder, which the person adds to their browser once. */
export const extensionFolder = (localAppData: string) => path.join(localAppData, "MoruDesk", "browser-extension")

/** The version in a folder's manifest.json, or undefined when there is none. */
export function manifestVersion(text: string | undefined) {
  try {
    const version = JSON.parse(text ?? "").version

    return typeof version === "string" ? version : undefined
  } catch {
    return undefined
  }
}

/**
 * Whether the installed folder should take the app's copy: only once the person set it up (the folder is there), and
 * only when the versions differ, since the browser reads these files as they are.
 */
export function extensionOutdated(bundled: string | undefined, installed: string | undefined) {
  return bundled !== undefined && installed !== undefined && bundled !== installed
}

const read = (file: string) => readFile(file, "utf8").catch(() => "")

/** opencode.json may hold comments, so this looks for the entry instead of parsing the file. */
export async function registered(configDir: string) {
  const files = await Promise.all(["opencode.json", "opencode.jsonc"].map((name) => read(path.join(configDir, name))))

  return files.some((text) => /"browse"\s*:\s*\{/.test(text))
}

/**
 * Whether a profile's preferences hold the extension. A removed extension leaves `"<id>":{...}` behind, so this looks for
 * the `path` only an installed one has, as install-browser.ps1 does.
 */
export function installed(text: string, id = EXTENSION) {
  const key = `"${id}":{`

  for (let at = text.indexOf(key); at >= 0; at = text.indexOf(key, at + 1)) {
    const start = at + key.length - 1
    let depth = 0
    let quoted = false
    let escaped = false
    let end = start

    for (; end < text.length; end++) {
      const char = text[end]

      if (quoted) {
        if (escaped) escaped = false
        else if (char === "\\") escaped = true
        else if (char === '"') quoted = false
        continue
      }

      if (char === '"') quoted = true
      else if (char === "{") depth++
      else if (char === "}" && --depth === 0) break
    }

    if (text.slice(start, end).includes('"path":"')) return true
  }

  return false
}

/**
 * The profile the browser opens when started without one, where install-browser.ps1 shows its guide and browse
 * connects. An extension added to another profile does not count: that profile is not the one in use.
 */
export function lastProfile(localState: string) {
  try {
    const name = JSON.parse(localState)?.profile?.last_used

    return typeof name === "string" && name && !/[\\/]|^\.\.?$/.test(name) ? name : "Default"
  } catch {
    return "Default"
  }
}

/** The same files install-browser.ps1 looks at: the preferences of each browser's profile in use. */
export async function hasExtension(localAppData: string) {
  for (const browser of ["Google/Chrome", "Microsoft/Edge"]) {
    const root = path.join(localAppData, ...browser.split("/"), "User Data")
    if (!existsSync(root)) continue
    const profile = lastProfile(await read(path.join(root, "Local State")))

    for (const name of ["Secure Preferences", "Preferences"]) {
      if (installed(await read(path.join(root, profile, name)))) return true
    }
  }

  return false
}

export async function browserControlState(input: {
  home: string
  configDir: string
  localAppData: string
}): Promise<BrowserControlState> {
  if (!existsSync(path.join(input.home, ".local", "bin", "browse.exe"))) return "off"

  if (!(await registered(input.configDir))) return "off"

  return (await hasExtension(input.localAppData)) ? "ready" : "extension"
}

/** The last line install-browser.ps1 left: why it stopped. */
export function lastLine(output: string) {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .at(-1)
}
