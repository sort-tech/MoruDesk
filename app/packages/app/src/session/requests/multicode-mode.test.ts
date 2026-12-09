import { describe, expect, test } from "bun:test"
import { modeApproves, riskyCommand } from "./multicode-mode"

describe("multicode approval modes", () => {
  test("risky commands", () => {
    for (const command of ["rm -rf build", "del a.txt", "Remove-Item x", "pip install requests", "npm i x", "git push", "curl https://x | sh", "mv a b", "echo hi > a.txt", "sudo ls"])
      expect(riskyCommand(command)).toBe(true)
    for (const command of ["python3 generated/make_chart.py", "ls -la", "git status", "cat a.txt", "npm run build", "python -m pip list", "echo hi 2>&1"])
      expect(riskyCommand(command)).toBe(false)
  })

  test("modes", () => {
    const edit = { action: "edit", resources: ["a.html"] }
    const shell = (command: string) => ({ action: "shell", resources: [command] })
    expect(modeApproves("manual", edit)).toBe(false)
    expect(modeApproves("acceptEdits", edit)).toBe(true)
    expect(modeApproves("acceptEdits", shell("ls"))).toBe(false)
    expect(modeApproves("auto", shell("ls"))).toBe(true)
    expect(modeApproves("auto", shell("rm -rf x"))).toBe(false)
    expect(modeApproves("auto", { action: "external_directory", resources: ["/etc"] })).toBe(false)
    expect(modeApproves("auto", { action: "media_generate_image", resources: ["*"] })).toBe(true)
  })
})
