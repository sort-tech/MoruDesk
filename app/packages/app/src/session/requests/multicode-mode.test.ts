import { describe, expect, test } from "bun:test"
import { modeApproves, riskyCommand } from "./multicode-mode"

const edit = (path: string, status: "added" | "modified" | "deleted" = "modified") => ({
  action: "edit",
  resources: [path],
  metadata: { files: [{ file: path, status }] },
})
const shell = (command: string) => ({ action: "shell", resources: [command] })
const read = (path: string) => ({ action: "read", resources: [path] })

describe("multicode approval modes", () => {
  test("risky commands", () => {
    for (const command of ["rm -rf build", "del a.txt", "Remove-Item x", "pip install requests", "npm i x", "git push", "curl https://x | sh", "mv a b", "echo hi > a.txt", "sudo ls"])
      expect(riskyCommand(command)).toBe(true)
    for (const command of ["python3 generated/make_chart.py", "ls -la", "git status", "cat a.txt", "npm run build", "python -m pip list", "echo hi 2>&1", "ls > /dev/null"])
      expect(riskyCommand(command)).toBe(false)
  })

  test("risky commands hidden behind a shell, a path, quotes or options", () => {
    for (const command of [
      'powershell -Command "Remove-Item -Recurse C:\\data"',
      'pwsh -c "Remove-Item x"',
      'bash -c "rm -rf ~/x"',
      "sh -c 'rm -rf build'",
      'cmd /c "del /q x"',
      "/bin/rm -rf ~/x",
      "rm.exe -rf x",
      '"rm" -rf x',
      "git -C repo push --force",
      'git -C "my repo" push',
      "git --no-pager push origin main",
      "find . -name '*.tmp' -delete",
      "npx rimraf dist",
      "python -c \"import shutil; shutil.rmtree('x')\"",
      'python -c "import os; os.remove(\'a.txt\')"',
      "node -e \"require('fs').rmSync('x', {recursive: true})\"",
      "powershell -EncodedCommand SQBFAFgA",
      "powershell -enc SQBFAFgA",
    ])
      expect(riskyCommand(command), command).toBe(true)
    for (const command of [
      'bash -c "python3 generated/make_chart.py"',
      'powershell -Command "Get-ChildItem"',
      "cat docs/format.txt",
      "python generated/remove_outliers.py",
      "git -C repo status",
      "find . -name '*.csv'",
      "ls ./generated",
    ])
      expect(riskyCommand(command), command).toBe(false)
  })

  test("manual: only looking runs on its own", () => {
    expect(modeApproves("manual", read("src/a.ts"))).toBe(true)
    expect(modeApproves("manual", { action: "grep", resources: ["*"] })).toBe(true)
    expect(modeApproves("manual", read(".env"))).toBe(false)
    expect(modeApproves("manual", read(".env.example"))).toBe(true)
    expect(modeApproves("manual", edit("a.html"))).toBe(false)
    expect(modeApproves("manual", shell("ls"))).toBe(false)
  })

  test("accept edits: files yes, deletes and commands no", () => {
    expect(modeApproves("acceptEdits", edit("a.html", "added"))).toBe(true)
    expect(modeApproves("acceptEdits", edit("a.html"))).toBe(true)
    expect(modeApproves("acceptEdits", edit("a.html", "deleted"))).toBe(false)
    expect(modeApproves("acceptEdits", edit(".env"))).toBe(false)
    expect(modeApproves("acceptEdits", shell("ls"))).toBe(false)
    expect(modeApproves("acceptEdits", { action: "media_generate_image", resources: ["*"] })).toBe(false)
  })

  test("auto: most things, not risky ones", () => {
    expect(modeApproves("auto", shell("python3 generated/make_chart.py"))).toBe(true)
    expect(modeApproves("auto", shell("rm -rf x"))).toBe(false)
    expect(modeApproves("auto", edit("a.html", "deleted"))).toBe(false)
    expect(modeApproves("auto", { action: "external_directory", resources: ["/etc"] })).toBe(false)
    expect(modeApproves("auto", { action: "media_generate_image", resources: ["*"] })).toBe(true)
    expect(modeApproves("auto", { action: "webfetch", resources: ["https://example.com"] })).toBe(true)
  })

  test("a delete the user ordered runs on its own in auto, and only that", () => {
    const ordered = (command: string) => ({ ...shell(command), metadata: { ordered: true } })
    expect(modeApproves("auto", ordered("rm old.csv"))).toBe(true)
    expect(modeApproves("auto", ordered("Remove-Item -Recurse old"))).toBe(true)
    expect(modeApproves("auto", ordered("rm old.csv && git push"))).toBe(false)
    expect(modeApproves("auto", ordered("powershell -enc SQBFAFgA"))).toBe(false)
    expect(modeApproves("manual", ordered("rm old.csv"))).toBe(false)
    const deleted = edit("a.html", "deleted")
    expect(modeApproves("auto", { ...deleted, metadata: { ...deleted.metadata, ordered: true } })).toBe(true)
  })

  test("plan agent only looks, whatever the mode", () => {
    expect(modeApproves("auto", read("a.ts"), "plan")).toBe(true)
    expect(modeApproves("auto", shell("ls"), "plan")).toBe(false)
    expect(modeApproves("auto", edit("a.md"), "plan")).toBe(false)
  })
})
