// MoruDesk: browser control lets the AI work in the person's own Chrome or Edge through the open source `browse`
// program. install-browser.ps1 (the MoruDesk repository's, shipped in resources/browser-control) sets it up; this reads
// how far that got. Node only, no Electron, so tests can run it on temporary folders.
import { existsSync } from "node:fs"
import { readdir, readFile } from "node:fs/promises"
import path from "node:path"

/**
 * - `off`: the program is missing, or opencode.json does not name it.
 * - `extension`: the program is there, but no Chrome or Edge profile has its extension.
 * - `ready`: both are there.
 */
export type BrowserControlState = "off" | "extension" | "ready"

/** The extension's id in the Chrome Web Store, as in install-browser.ps1. */
export const EXTENSION = "mfnicocicmmlkpjnaffgihfjhdgjkdjg"

const read = (file: string) => readFile(file, "utf8").catch(() => "")

/** opencode.json may hold comments, so this looks for the entry instead of parsing the file. */
export async function registered(configDir: string) {
  const files = await Promise.all(["opencode.json", "opencode.jsonc"].map((name) => read(path.join(configDir, name))))

  return files.some((text) => /"browse"\s*:\s*\{/.test(text))
}

/** The same files browse and install-browser.ps1 look at: each profile's preferences list its extensions. */
export async function hasExtension(localAppData: string) {
  for (const browser of ["Google/Chrome", "Microsoft/Edge"]) {
    const root = path.join(localAppData, ...browser.split("/"), "User Data")

    // One profile at a time: these files can be several megabytes.
    for (const profile of await readdir(root).catch(() => [])) {
      for (const name of ["Secure Preferences", "Preferences"]) {
        if ((await read(path.join(root, profile, name))).includes(`"${EXTENSION}":{`)) return true
      }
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
