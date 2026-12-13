import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { browserControlState, EXTENSION, lastLine } from "./morudesk-browser-control-files"

let root: string

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "browser-control-"))
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

const write = (file: string, text: string) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  writeFileSync(path.join(root, file), text)
}

const state = () =>
  browserControlState({ home: root, configDir: path.join(root, "config"), localAppData: path.join(root, "local") })

test("goes from off to extension to ready", async () => {
  expect(await state()).toBe("off")
  write(".local/bin/browse.exe", "")
  expect(await state()).toBe("off")
  write("config/opencode.json", `{ // mine\n "mcp": { "media": {} } }`)
  expect(await state()).toBe("off")
  write("config/opencode.json", `{ // mine\n "mcp": { "browse": { "type": "local" } } }`)
  expect(await state()).toBe("extension")
  write("local/Google/Chrome/User Data/Local State", "{}")
  write("local/Google/Chrome/User Data/Default/Secure Preferences", `{"extensions":{"settings":{"other":{}}}}`)
  expect(await state()).toBe("extension")
  write("local/Microsoft/Edge/User Data/Profile 1/Preferences", `{"extensions":{"settings":{"${EXTENSION}":{}}}}`)
  expect(await state()).toBe("ready")
})

test("the last line says why the setup stopped", () => {
  expect(lastLine("==> one\r\n    two  \r\n\r\n")).toBe("two")
  expect(lastLine("\n")).toBeUndefined()
})
