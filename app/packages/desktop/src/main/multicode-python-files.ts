// MultiCode: the mc-python launchers that multicode-python.ts writes. Kept apart from Electron so tests can load it.
import path from "node:path"

const env = ["PYTHONUTF8=1", "PYTHONIOENCODING=utf-8", "MPLBACKEND=Agg"]

// cmd reads a batch file in the OEM code page, so a non-ASCII user folder would break a literal path. The install
// folder is under %LOCALAPPDATA%, so the file names it through the variable.
export function commandFiles(python: string, local: string) {
  const inLocal = python.toLowerCase().startsWith(local.toLowerCase() + path.win32.sep)
  const batchPath = inLocal ? "%LOCALAPPDATA%" + python.slice(local.length) : python
  return {
    "mc-python.cmd": ["@echo off", ...env.map((item) => `set "${item}"`), `"${batchPath}" %*`, ""].join("\r\n"),
    // Git Bash and other sh shells skip .cmd files; cmd and PowerShell skip this one, which has no extension.
    "mc-python": ["#!/bin/sh", `export ${env.join(" ")}`, `exec "${python.replaceAll("\\", "/")}" "$@"`, ""].join("\n"),
  }
}
