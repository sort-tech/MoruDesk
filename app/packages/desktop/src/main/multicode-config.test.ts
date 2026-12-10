import { afterEach, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { deployConfig, MANIFEST, planDeploy, registerMedia, withMedia } from "./multicode-config-files"

const roots: string[] = []

function folder(files: Record<string, string> = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), "multicode-config-"))
  roots.push(root)
  for (const [file, content] of Object.entries(files)) write(root, file, content)
  return root
}

function write(root: string, file: string, content: string) {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  writeFileSync(path.join(root, file), content)
}

const read = (root: string, file: string) => readFileSync(path.join(root, file), "utf8")

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

test("plan: writes new files, updates untouched ones, keeps changed and deleted ones", () => {
  const plan = planDeploy({
    bundle: { "new.md": "n2", "same.md": "s", "untouched.md": "u2", "changed.md": "c2", "deleted.md": "d2" },
    manifest: {
      files: { "same.md": "s", "untouched.md": "u1", "changed.md": "c1", "deleted.md": "d1", "gone.md": "g" },
    },
    target: { "same.md": "s", "untouched.md": "u1", "changed.md": "mine", "gone.md": "g" },
  })

  expect(plan.actions).toEqual([
    { type: "write", path: "new.md" },
    { type: "write", path: "untouched.md" },
    { type: "delete", path: "gone.md" },
  ])
  expect(plan.manifest.files).toEqual({
    "new.md": "n2",
    "same.md": "s",
    "untouched.md": "u2",
    "changed.md": "c1",
    "deleted.md": "d1",
  })
})

test("plan: before the app managed the folder, different files are backed up and replaced", () => {
  const plan = planDeploy({ bundle: { "a.md": "a2", "b.md": "b" }, manifest: undefined, target: { "a.md": "a1" } })
  expect(plan.actions).toEqual([
    { type: "backup", path: "a.md" },
    { type: "write", path: "b.md" },
  ])
})

test("deploy: first run over an install.cmd folder, then an update that keeps the user's edit", () => {
  const target = folder({ "commands/image.md": "old image", "commands/mine.md": "user command", "memory.md": "m" })
  const v1 = folder({ "AGENTS.md": "agents 1", "commands/image.md": "image 1", "skills/pdf/SKILL.md": "pdf 1" })
  const now = new Date("2026-12-10T12:00:00Z")

  deployConfig(v1, target, now)
  expect(read(target, "commands/image.md")).toBe("image 1")
  expect(read(target, ".multicode-backup/20261210T120000/commands/image.md")).toBe("old image")
  expect(read(target, "commands/mine.md")).toBe("user command")
  expect(read(target, "memory.md")).toBe("m")
  expect(existsSync(path.join(target, MANIFEST))).toBe(true)

  // Nothing changed: nothing to do.
  expect(deployConfig(v1, target, now)).toEqual([])

  write(target, "AGENTS.md", "my agents")
  const v2 = folder({ "AGENTS.md": "agents 2", "commands/image.md": "image 2" })
  expect(deployConfig(v2, target, now)).toEqual([
    { type: "write", path: "commands/image.md" },
    { type: "delete", path: "skills/pdf/SKILL.md" },
  ])
  expect(read(target, "AGENTS.md")).toBe("my agents")
  expect(read(target, "commands/image.md")).toBe("image 2")
  expect(existsSync(path.join(target, "skills/pdf/SKILL.md"))).toBe(false)
})

test("deploy: skips dot files in the bundle", () => {
  const target = folder()
  deployConfig(folder({ ".version": "x", "a.md": "a" }), target)
  expect(readdirSync(target).sort()).toEqual([MANIFEST, "a.md"].sort())
})

const configDir = path.join("C:", "Users", "a", ".config", "opencode")
const python = "C:\\Program Files\\MultiCode\\resources\\python\\python.exe"

test("media: added when missing, keeping the rest of the config", () => {
  const next = withMedia({ model: "litellm/gpt-oss", mcp: { other: { type: "remote" } } }, python, configDir)
  expect(next).toEqual({
    model: "litellm/gpt-oss",
    mcp: {
      other: { type: "remote" },
      media: {
        type: "local",
        command: [python, path.join(configDir, "mcp", "media-mcp.py")],
        environment: { PYTHONUTF8: "1" },
        enabled: true,
      },
    },
  })
})

test("media: the installer's PowerShell entry moves to Python and keeps its environment", () => {
  const next = withMedia(
    {
      mcp: {
        media: {
          type: "local",
          command: ["powershell", "-File", path.join(configDir, "mcp", "media-mcp.ps1")],
          environment: { LITELLM_BASE_URL: "http://gw:4000", LITELLM_IMAGE_MODEL: "flux" },
          enabled: false,
        },
      },
    },
    python,
    configDir,
  )
  expect(next?.["mcp"]).toEqual({
    media: {
      type: "local",
      command: [python, path.join(configDir, "mcp", "media-mcp.py")],
      environment: { LITELLM_BASE_URL: "http://gw:4000", LITELLM_IMAGE_MODEL: "flux", PYTHONUTF8: "1" },
      enabled: false,
    },
  })
  // Once moved, nothing more to change.
  expect(withMedia(next!, python, configDir)).toBeUndefined()
})

test("media: an entry someone set up themselves stays", () => {
  expect(withMedia({ mcp: { media: { type: "local", command: ["node", "my-media.js"] } } }, python, configDir)).toBe(
    undefined,
  )
})

test("registerMedia: creates opencode.json, and leaves a file with comments alone", () => {
  const dir = folder({ "mcp/media-mcp.py": "print()" })
  expect(registerMedia(dir, "python3")).toBe(true)
  expect(JSON.parse(read(dir, "opencode.json")).mcp.media.command).toEqual([
    "python3",
    path.join(dir, "mcp", "media-mcp.py"),
  ])
  expect(registerMedia(dir, "python3")).toBe(false)

  const commented = folder({ "mcp/media-mcp.py": "print()", "opencode.jsonc": '{\n  // mine\n  "model": "x"\n}\n' })
  expect(registerMedia(commented, "python3")).toBe(false)
  expect(read(commented, "opencode.jsonc")).toContain("// mine")

  // Without the script there is nothing to register.
  expect(registerMedia(folder(), "python3")).toBe(false)
})

test("plan: a file the bundle only renamed by case is not deleted", () => {
  const plan = planDeploy({
    bundle: { "skills/pdf/SKILL.md": "p" },
    manifest: { files: { "skills/PDF/SKILL.md": "p" } },
    target: { "skills/pdf/SKILL.md": "p", "skills/PDF/SKILL.md": "p" },
  })
  expect(plan.actions).toEqual([])
})

test("registerMedia: with opencode.json and opencode.jsonc, writes the .jsonc one as OpenCode does", () => {
  const dir = folder({ "mcp/media-mcp.py": "print()", "opencode.json": "{}\n", "opencode.jsonc": '{ "model": "x" }\n' })
  expect(registerMedia(dir, "python3")).toBe(true)
  expect(JSON.parse(read(dir, "opencode.jsonc")).mcp.media).toBeDefined()
  expect(read(dir, "opencode.json")).toBe("{}\n")
})
