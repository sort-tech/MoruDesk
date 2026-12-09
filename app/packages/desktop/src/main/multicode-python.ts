// MultiCode: the Windows setup ships a portable Python in resources\python (built by the MultiCode repository's
// runtime/build-python.sh, with pandas, duckdb and the Office libraries). Skills run it as `mc-python`, so this puts
// that command in %LOCALAPPDATA%\MultiCode\bin and the folder on PATH: in this process, for the CLI it starts, and in
// the user's PATH, for terminals and anything started later.
import { execFile } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { app } from "electron"
import { commandFiles } from "./multicode-python-files"

type Paths = { python: string; bin: string }

function paths(): Paths | undefined {
  const local = process.env.LOCALAPPDATA
  if (process.platform !== "win32" || !app.isPackaged || !local) return
  const python = path.join(process.resourcesPath, "python", "python.exe")
  if (!existsSync(python)) return
  return { python, bin: path.join(local, "MultiCode", "bin") }
}

function writeIfChanged(file: string, content: string) {
  try {
    if (readFileSync(file, "utf8") === content) return
  } catch {}
  writeFileSync(file, content, "utf8")
}

// Synchronous and cheap (two small files at most), so the CLI the app starts next already finds the command.
export function preparePython() {
  const found = paths()
  if (!found) return
  try {
    mkdirSync(found.bin, { recursive: true })
    for (const [name, content] of Object.entries(commandFiles(found.python, process.env.LOCALAPPDATA!)))
      writeIfChanged(path.join(found.bin, name), content)
  } catch (error) {
    console.warn("[multicode] could not write mc-python", error)
    return
  }
  const parts = (process.env.PATH ?? "").split(";").filter(Boolean)
  if (!parts.some((item) => item.toLowerCase() === found.bin.toLowerCase()))
    process.env.PATH = [found.bin, ...parts].join(";")
  void registerUserPath(found.bin)
}

// Adds the folder to the user's PATH once. PowerShell keeps the value's REG_EXPAND_SZ type (setx would not, and
// truncates at 1024 characters) and setting MULTICODE_HOME through .NET announces the change to running programs.
const script = `
$k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
$p = [string]$k.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
$b = $env:MULTICODE_BIN
if (($p -split ';') -notcontains $b) {
  $n = if ($p.TrimEnd(';')) { $p.TrimEnd(';') + ';' + $b } else { $b }
  $k.SetValue('Path', $n, [Microsoft.Win32.RegistryValueKind]::ExpandString)
}
$k.Close()
[Environment]::SetEnvironmentVariable('MULTICODE_HOME', (Split-Path $b), 'User')
`

function run(file: string, args: string[], extra?: Record<string, string>) {
  return new Promise<string>((resolve) =>
    execFile(file, args, { windowsHide: true, env: { ...process.env, ...extra } }, (error, stdout) =>
      resolve(error ? "" : stdout),
    ),
  )
}

async function registerUserPath(bin: string) {
  const current = await run("reg", ["query", "HKCU\\Environment", "/v", "Path"])
  if (
    current
      .toLowerCase()
      .split(/[;\r\n]/)
      .some((item) => item.trim() === bin.toLowerCase())
  )
    return
  const encoded = Buffer.from(script, "utf16le").toString("base64")
  await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], { MULTICODE_BIN: bin })
}
