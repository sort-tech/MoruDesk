export * as FileSeen from "./file-seen.js"

import { createHash } from "node:crypto"
import { makeGlobalNode } from "@opencode/util/effect/app-node"
import { Context, Effect, Layer } from "effect"
import type { Session } from "@opencode/schema/session"
import type { Files } from "./environment/index.js"
import { FileMutation } from "./file-mutation.js"

// MoruDesk: subagents, and conversations on the same folder, work on the same files at the same time. A whole-file
// write built from an older copy silently drops what another session saved since, so each session's last seen version
// of a file is kept here for the write tool to compare. Only in memory: after a restart a file is read once more.

type Read = Effect.Success<ReturnType<Files["read"]>>

export interface Interface {
  /** Remember the version of a file whose content a session was just given or just saved. */
  readonly remember: (sessionID: Session.ID, target: FileMutation.Target, version: string) => Effect.Effect<void>
  /** Compare a file, read whole, with the version the session last saw. */
  readonly status: (
    sessionID: Session.ID,
    target: FileMutation.Target,
    file: Read,
  ) => Effect.Effect<"current" | "changed" | "unread">
}

export class Service extends Context.Service<Service, Interface>()("@opencode/FileSeen") {}

// A forgotten file only costs one more read.
const MAX_ENTRIES = 20_000

export const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")
const stamp = (file: Read) => `${file.info.size}:${file.info.mtimeMs}`

/** The version a read found. The read tool loads only the start of a large file, which has no digest to compare later. */
export const version = (file: Read) => (file.bytes.length >= file.info.size ? digest(file.bytes) : stamp(file))

const layer = Layer.sync(Service, () => {
  const versions = new Map<string, string>()
  const entry = (sessionID: Session.ID, target: FileMutation.Target) => `${sessionID}:${FileMutation.fileKey(target)}`
  return Service.of({
    remember: (sessionID, target, version) =>
      Effect.sync(() => {
        const id = entry(sessionID, target)
        versions.delete(id)
        versions.set(id, version)
        if (versions.size > MAX_ENTRIES) versions.delete(versions.keys().next().value!)
      }),
    status: (sessionID, target, file) =>
      Effect.sync(() => {
        const seen = versions.get(entry(sessionID, target))
        if (seen === undefined) return "unread"
        return seen === digest(file.bytes) || seen === stamp(file) ? "current" : "changed"
      }),
  })
})

export const node = makeGlobalNode({ service: Service, layer, deps: [] })
