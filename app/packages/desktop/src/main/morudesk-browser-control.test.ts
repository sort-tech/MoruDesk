import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  browserControlState,
  EXTENSION,
  extensionFolder,
  extensionOutdated,
  installed,
  lastLine,
  profilesInUse,
  manifestVersion,
} from "./morudesk-browser-control-files"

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
  write(
    "local/Microsoft/Edge/User Data/Profile 1/Preferences",
    `{"extensions":{"settings":{"${EXTENSION}":{"was_installed_by_default":true}}}}`,
  )
  expect(await state()).toBe("extension")
  write(
    "local/Microsoft/Edge/User Data/Profile 1/Preferences",
    `{"extensions":{"settings":{"${EXTENSION}":{"location":4,"path":"C:\\\\x"}}}}`,
  )
  // Profile 1 is not in use
  expect(await state()).toBe("extension")
  write("local/Microsoft/Edge/User Data/Local State", `{"profile":{"last_used":"Profile 1"}}`)
  expect(await state()).toBe("ready")
})

test("only the profiles in use count", () => {
  expect(profilesInUse(`{"profile":{"last_used":"Profile 2","last_active_profiles":["Default","Profile 2"]}}`)).toEqual(
    ["Profile 2", "Default"],
  )
  expect(profilesInUse(`{"profile":{}}`)).toEqual(["Default"])
  expect(profilesInUse("not json")).toEqual(["Default"])
  expect(profilesInUse(`{"profile":{"last_used":"..\\\\x"}}`)).toEqual(["Default"])
})

test("the last line says why the setup stopped", () => {
  expect(lastLine("==> one\r\n    two  \r\n\r\n")).toBe("two")
  expect(lastLine("\n")).toBeUndefined()
})

test("the extension folder is replaced only when it is set up and another version", () => {
  expect(manifestVersion(`{ "version": "0.5.1", "name": "x" }`)).toBe("0.5.1")
  expect(manifestVersion("not json")).toBeUndefined()
  expect(manifestVersion(undefined)).toBeUndefined()
  expect(extensionOutdated("0.5.2", "0.5.1")).toBe(true)
  expect(extensionOutdated("0.5.1", "0.5.1")).toBe(false)
  expect(extensionOutdated("0.5.2", undefined)).toBe(false)
  expect(extensionOutdated(undefined, "0.5.1")).toBe(false)
  expect(extensionFolder(path.join("C:", "Local"))).toBe(path.join("C:", "Local", "MoruDesk", "browser-extension"))
})

test("a removed extension's leftovers do not count as installed", () => {
  const leftover = `{"pinned":{"${EXTENSION}":{"a":"}"}},"settings":{"${EXTENSION}":{"disable_reasons":{},"x":{"path":1}}}}`
  expect(installed(leftover)).toBe(false)
  expect(installed(`{"settings":{"${EXTENSION}":{"manifest":{"name":"a\\"b"},"path":"C:\\\\e"}}}`)).toBe(true)
  expect(installed(`{"settings":{"other":{"path":"x"}}}`)).toBe(false)
})
