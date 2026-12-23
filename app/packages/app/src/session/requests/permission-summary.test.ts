import { describe, expect, test } from "bun:test"
import { summarizePermission, type PermissionKind } from "./permission-summary"

const shell = (resources: string[], metadata?: { deleting: string[] }) =>
  summarizePermission({ action: "shell", resources, metadata })

describe("summarizePermission", () => {
  test("names what a command does", () => {
    const kinds: Record<string, PermissionKind> = {
      "Remove-Item a.txt": "delete",
      "rm -rf build": "delete",
      "npm install react": "install",
      "pip uninstall pandas": "install",
      "git push origin main": "publish",
      "npm publish --tag canary": "publish",
      "taskkill /IM excel.exe": "stop",
      "shutdown /s": "power",
      "mc-python .morudesk\\합계.py": "script",
      "Get-ChildItem": "command",
      "echo removed": "command",
    }
    expect(Object.fromEntries(Object.keys(kinds).map((command) => [command, shell([command]).kind]))).toEqual(kinds)
  })

  test("is named by the most serious part, wherever it is, and keeps every part", () => {
    const commands = ["npm install react", "Get-ChildItem", "rm -rf /"]
    expect(shell(commands)).toEqual({ kind: "delete", targets: [], technical: commands })
  })

  test("shows what a script deletes", () => {
    expect(shell(["mc-python a.py"], { deleting: ["os.remove('b.txt')"] })).toEqual({
      kind: "delete",
      targets: ["os.remove('b.txt')"],
      technical: ["mc-python a.py"],
    })
  })

  test("tells new, changed and deleted files apart", () => {
    const edit = (...statuses: string[]) =>
      summarizePermission({
        action: "edit",
        resources: ["a.md"],
        metadata: { files: statuses.map((status) => ({ status })) },
      }).kind
    expect(edit("added")).toBe("create")
    expect(edit("added", "modified")).toBe("edit")
    expect(edit("modified", "deleted")).toBe("delete")
    expect(edit()).toBe("edit")
  })

  test("warns about files that hold keys", () => {
    const read = (resource: string) => summarizePermission({ action: "read", resources: [resource] }).kind
    expect(read("app/.env")).toBe("secret")
    expect(read("README.md")).toBe("read")
  })

  test("shows an unknown tool by its name with what it is given", () => {
    expect(summarizePermission({ action: "linear_save_comment", resources: ["*"] })).toEqual({
      kind: "tool",
      targets: ["linear_save_comment"],
      technical: [],
    })
    expect(summarizePermission({ action: "constructor", resources: [] }).kind).toBe("tool")
  })
})
