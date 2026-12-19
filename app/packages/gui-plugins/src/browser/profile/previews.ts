import type { Session } from "electron"
import { previewScheme } from "../scheme"
import type { PreviewSource } from "../workspace-file"
import { servePreview } from "./serve"
import { FileVerificationError } from "../file-verification"
import type { HandlePath } from "../disk"

export function createPreviews(session: Session, signal: AbortSignal, verifier: HandlePath) {
  signal.throwIfAborted()
  const grants = new Map<string, PreviewSource>()
  const failures = new Map<string, string>()

  // A stable host can back several tabs of the same file; it stays granted until the last one lets go.
  const holders = new Map<string, number>()
  const stable = new Set<string>()

  const release = (host: string, all = false) => {
    const left = all ? 0 : (holders.get(host) ?? 1) - 1
    if (left > 0) return void holders.set(host, left)
    holders.delete(host)
    if (!grants.delete(host)) return
    failures.delete(host)
    // A local file keeps its own origin across reloads, so its saved data stays like a page opened from disk.
    if (stable.delete(host)) return
    void session.clearStorageData({ origin: `${previewScheme}://${host}`, storages: ["localstorage", "indexdb", "cachestorage", "filesystem"] }).catch(() => undefined)
  }

  // File loaders reject for disappearing or unreadable files. Refuse the request without throwing into Electron.
  session.protocol.handle(previewScheme, (request) => {
    const host = new URL(request.url).host

    if (failures.get(host) === request.url) failures.delete(host)

    return servePreview(request, grants, verifier).catch((error) => {
      if (error instanceof FileVerificationError && grants.has(host)) failures.set(host, request.url)

      return Response.error()
    })
  })
  let active = true

  const dispose = () => {
    if (!active) return
    active = false
    signal.removeEventListener("abort", dispose)
    grants.forEach((_roots, host) => release(host, true))
    session.protocol.unhandle(previewScheme)
  }

  // Revoke synchronously, before async pane teardown can exceed the plugin host's reload deadline.
  signal.addEventListener("abort", dispose, { once: true })

  return {
    failure(url: string) {
      if (!URL.canParse(url)) return
      const request = new URL(url)
      request.hash = ""

      return failures.get(request.host) === request.href ? FileVerificationError.code : undefined
    },
    /** `key` gives the same file the same origin every time it opens; without it each grant gets a fresh one. */
    grant(source: PreviewSource, lifetime: AbortSignal, key?: string) {
      signal.throwIfAborted()
      lifetime.throwIfAborted()
      const host = key ?? crypto.randomUUID()
      if (key) stable.add(host)
      holders.set(host, (holders.get(host) ?? 0) + 1)
      grants.set(host, source)

      let held = true
      const revoke = () => {
        lifetime.removeEventListener("abort", revoke)
        if (!held) return
        held = false
        release(host)
      }

      // Revoke at detach, not after the attachment's asynchronous network finalizers complete.
      lifetime.addEventListener("abort", revoke, { once: true })

      return { host, release: revoke }
    },
    dispose,
  }
}
