import { expect, test } from "bun:test"
import { commandFiles } from "./multicode-python-files"

test("mc-python.cmd names a python under %LOCALAPPDATA% through the variable", () => {
  const local = "C:\\Users\\홍길동\\AppData\\Local"
  const files = commandFiles(`${local}\\Programs\\ai.opencode.desktop\\resources\\python\\python.exe`, local)
  expect(files["mc-python.cmd"]).toBe(
    [
      "@echo off",
      'set "PYTHONUTF8=1"',
      'set "PYTHONIOENCODING=utf-8"',
      'set "MPLBACKEND=Agg"',
      '"%LOCALAPPDATA%\\Programs\\ai.opencode.desktop\\resources\\python\\python.exe" %*',
      "",
    ].join("\r\n"),
  )
  expect(files["mc-python"]).toContain(
    'exec "C:/Users/홍길동/AppData/Local/Programs/ai.opencode.desktop/resources/python/python.exe" "$@"',
  )
})

test("mc-python.cmd keeps a python outside %LOCALAPPDATA% as it is", () => {
  const files = commandFiles("D:\\Apps\\MultiCode\\resources\\python\\python.exe", "C:\\Users\\a\\AppData\\Local")
  expect(files["mc-python.cmd"]).toContain('"D:\\Apps\\MultiCode\\resources\\python\\python.exe" %*')
})
