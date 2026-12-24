import { afterEach, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  BACKUP,
  deployConfig,
  INSTRUCTIONS,
  MANIFEST,
  planDeploy,
  registerMedia,
  USER_INSTRUCTIONS,
  withMedia,
} from "./multicode-config-files"
import { ownInstructions } from "./multicode-instructions"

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
  write(target, "commands/image.md", "my image")
  const v2 = folder({ "AGENTS.md": "agents 2", "commands/image.md": "image 2" })
  expect(deployConfig(v2, target, now)).toEqual([
    { type: "write", path: INSTRUCTIONS },
    { type: "delete", path: "skills/pdf/SKILL.md" },
  ])
  expect(read(target, "AGENTS.md")).toBe("my agents")
  expect(read(target, INSTRUCTIONS)).toEndWith("agents 2")
  expect(read(target, "commands/image.md")).toBe("my image")
  expect(existsSync(path.join(target, "skills/pdf/SKILL.md"))).toBe(false)
})

/** The folder as an app before the split left it: its instructions in AGENTS.md, noted in the manifest. */
function before(shipped: string, now: string | undefined) {
  const sum = createHash("sha256").update(shipped).digest("hex")
  return folder({
    [MANIFEST]: JSON.stringify({ files: { [USER_INSTRUCTIONS]: sum } }),
    ...(now === undefined ? {} : { [USER_INSTRUCTIONS]: now }),
  })
}

const now = new Date("2026-12-24T12:00:00Z")
const copies = `${BACKUP}/20261224T120000`
// Lines earlier versions really shipped.
const SHIPPED = [
  "# 공통 지침 (모든 프로젝트에 적용)",
  "",
  "## 말투와 진행",
  "- 답변과 설명은 한국어로, 쉬운 말로 짧게 한다. 사용자는 개발자가 아닐 수 있다.",
  "",
  "## 기억",
  "- 대화를 시작할 때 그 파일이 있으면 읽고 따른다.",
  "",
].join("\n")

test("split: untouched instructions move to the app's file and AGENTS.md is free for the user", () => {
  const target = before(SHIPPED, SHIPPED)
  const bundle = folder({ [USER_INSTRUCTIONS]: "new base" })

  deployConfig(bundle, target, now)
  expect(existsSync(path.join(target, USER_INSTRUCTIONS))).toBe(false)
  expect(read(target, INSTRUCTIONS)).toEndWith("\n\nnew base")

  // What the user writes there from now on is never touched, even a line the app once shipped.
  write(target, USER_INSTRUCTIONS, SHIPPED)
  expect(deployConfig(bundle, target, now)).toEqual([])
  expect(read(target, USER_INSTRUCTIONS)).toBe(SHIPPED)
})

test("split: an edited AGENTS.md keeps only the user's lines, with a copy of the whole", () => {
  const edited = SHIPPED.replace("## 기억", "- 반말로 답한다.\n\n## 기억") + "\n## 우리 회사\n- 표로 정리한다.\n"
  const target = before(SHIPPED, edited)

  expect(deployConfig(folder({ [USER_INSTRUCTIONS]: "new base" }), target, now)).toEqual([
    { type: "write", path: INSTRUCTIONS },
    { type: "split", path: USER_INSTRUCTIONS },
  ])
  expect(read(target, `${copies}/${USER_INSTRUCTIONS}`)).toBe(edited)
  expect(read(target, USER_INSTRUCTIONS)).toBe(
    "# 공통 지침 (모든 프로젝트에 적용)\n\n## 말투와 진행\n\n- 반말로 답한다.\n\n## 우리 회사\n- 표로 정리한다.\n",
  )
})

test("split: an AGENTS.md that Notepad saved as CP949 or UTF-16 keeps the user's Korean", () => {
  const files = [
    // "- 기억\n- 서울 보고\n" as CP949, which Node cannot write.
    Buffer.from("2d20b1e2beef0a2d20bcadbfef20bab8b0ed0a", "hex"),
    Buffer.from("\uFEFF- 기억\n- 서울 보고\n", "utf16le"),
  ]

  for (const bytes of files) {
    const target = before("- 기억\n", "")
    writeFileSync(path.join(target, USER_INSTRUCTIONS), bytes)
    deployConfig(folder({ [USER_INSTRUCTIONS]: "- 기억\n" }), target, now)
    expect(read(target, USER_INSTRUCTIONS)).toBe("- 서울 보고\n")
    expect(readFileSync(path.join(target, copies, USER_INSTRUCTIONS)).equals(bytes)).toBe(true)
  }
})

test("split: with no manifest, shipped instructions go and the user's own stay as they are", () => {
  const bundle = folder({ [USER_INSTRUCTIONS]: "new base" })
  const shipped = folder({ [USER_INSTRUCTIONS]: SHIPPED.replaceAll("\n", "\r\n") })
  deployConfig(bundle, shipped, now)
  expect(existsSync(path.join(shipped, USER_INSTRUCTIONS))).toBe(false)
  expect(existsSync(path.join(shipped, copies, USER_INSTRUCTIONS))).toBe(true)

  // A PC that had only the command line has the instructions the app ships today.
  const today = folder({ [USER_INSTRUCTIONS]: "new base\n- 내 줄" })
  deployConfig(bundle, today, now)
  expect(read(today, USER_INSTRUCTIONS)).toBe("- 내 줄\n")

  const mine = "# 내 지침\r\n\r\n\r\n\r\n- 짧게\r\n"
  const own = folder({ [USER_INSTRUCTIONS]: mine })
  expect(deployConfig(bundle, own, now)).toEqual([{ type: "write", path: INSTRUCTIONS }])
  expect(read(own, USER_INSTRUCTIONS)).toBe(mine)
})

test("split: deleted instructions stay away, and changed ones come back with a copy", () => {
  const bundle = folder({ [USER_INSTRUCTIONS]: "base 1" })
  const without = before(SHIPPED, undefined)
  expect(deployConfig(bundle, without, now)).toEqual([])
  expect(existsSync(path.join(without, INSTRUCTIONS))).toBe(false)
  expect(deployConfig(bundle, without, now)).toEqual([])

  const target = folder()
  deployConfig(bundle, target, now)
  write(target, INSTRUCTIONS, "changed")
  expect(deployConfig(folder({ [USER_INSTRUCTIONS]: "base 2" }), target, now)).toEqual([
    { type: "backup", path: INSTRUCTIONS },
  ])
  expect(read(target, INSTRUCTIONS)).toEndWith("base 2")
  expect(read(target, `${copies}/${INSTRUCTIONS}`)).toBe("changed")
})

test("split: a code block goes only when all of it was shipped", () => {
  const block = ["```python", "import mc_data as mc", "import matplotlib.pyplot as plt", "```"]
  expect(ownInstructions(block.join("\n"))).toBe("")
  const mine = [...block.slice(0, 3), "print('내 코드')", "```"].join("\n")
  expect(ownInstructions(`${mine}\n`)).toBe(mine)
  expect(ownInstructions("```\n열린 채로 둔 블록")).toBe("```\n열린 채로 둔 블록")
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
