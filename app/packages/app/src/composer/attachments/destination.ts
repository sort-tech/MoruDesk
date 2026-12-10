import type { Accessor } from "solid-js"
import { useServer } from "@/runtime/server/current"
import { useServerSDK } from "@/runtime/server/client"
import { createApiForServer } from "@/runtime/server/api"
import { uuid } from "@opencode/util/uuid"
import { useWorkspaceLocation } from "@/workspaces/location"
import type { ComposerControls } from "../adapter"

// Where a prompt is headed: the model that reads it and the server that runs its tools.
export type AttachmentDestination = {
  /** Input modalities the selected model reads natively. */
  input: { image: boolean; pdf: boolean }
  /** The server shares the client's filesystem, so an attachment's source path resolves as-is. */
  local: boolean
  /** The working folder the session's tools run in, when there is one. */
  directory?: string
  /** Streams a file into the working folder's 첨부 folder (or the server's temporary directory without one) and
   * returns its absolute path there. */
  upload: (file: File, report: (loaded: number) => void, signal: AbortSignal) => Promise<string>
}

export function useAttachmentDestination(controls: Accessor<ComposerControls>) {
  const server = useServer()
  const sdk = useServerSDK()
  const location = useWorkspaceLocation()

  return (): AttachmentDestination => ({
    input: controls().model.selection.current()?.capabilities.input ?? { image: false, pdf: false },
    local: server.isLocal,
    directory: location().directory || undefined,
    upload: async (file, report, signal) => {
      const directory = location().directory
      const api = createApiForServer({ server: sdk.http, fetch: progressFetch(report) })

      // MultiCode: a dropped file is copied into the working folder's 첨부 folder, so the model reads it without an
      // outside-folder approval and what it makes lands beside it. The original stays where it was.
      if (directory) {
        const taken = await sdk.api.file
          .list({ location: { directory }, path: ATTACHMENT_FOLDER }, { signal })
          .then((result) => result.data.map((entry) => fileName(entry.path)))
          .catch(() => [] as string[])
        const written = await api.experimental.file.write(
          {
            location: { directory },
            path: `${ATTACHMENT_FOLDER}/${uniqueFileName(file.name, taken)}`,
            payload: file,
          },
          { signal },
        )

        return written.data.path
      }

      const info = await sdk.api.server.info({ signal })

      // One directory per upload keeps the original filename without collisions; the server
      // normalizes the separators and returns the resolved path.
      const written = await api.experimental.file.write(
        {
          location: { directory },
          path: `${info.paths.tmp}/uploads/${uuid()}/${file.name}`,
          payload: file,
        },
        { signal },
      )

      return written.data.path
    },
  })
}

/** MultiCode: the working folder's folder for dropped and pasted files. */
export const ATTACHMENT_FOLDER = "첨부"

function fileName(path: string) {
  return path.split(/[\\/]/).pop() ?? path
}

/** `name`, or `name (2)`, `name (3)`… before the extension when a file of that name is already there. */
export function uniqueFileName(name: string, taken: readonly string[]) {
  const used = new Set(taken.map((item) => item.toLowerCase()))

  if (!used.has(name.toLowerCase())) return name
  const dot = name.lastIndexOf(".")
  const stem = dot > 0 ? name.slice(0, dot) : name
  const extension = dot > 0 ? name.slice(dot) : ""

  for (let index = 2; ; index++) {
    const candidate = `${stem} (${index})${extension}`

    if (!used.has(candidate.toLowerCase())) return candidate
  }
}

/** Whether `path` lies inside `directory`, ignoring separator style and, as on Windows and macOS, letter case. */
export function insideDirectory(path: string, directory: string | undefined) {
  if (!directory) return false
  const normal = (value: string) => value.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()
  const root = normal(directory)

  return normal(path).startsWith(`${root}/`)
}

// fetch cannot report upload progress and Chromium only streams request bodies over HTTP/2, so
// the one request that needs both goes through XMLHttpRequest. The browser streams the File
// from disk; nothing is buffered in the renderer.
function progressFetch(report: (loaded: number) => void): typeof globalThis.fetch {
  const send = (input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      const signal = init?.signal

      if (signal?.aborted) return reject(new DOMException("Upload aborted", "AbortError"))

      const xhr = new XMLHttpRequest()
      xhr.open(init?.method ?? "GET", input instanceof Request ? input.url : String(input))

      new Headers(init?.headers).forEach((value, name) => xhr.setRequestHeader(name, value))
      xhr.upload.addEventListener("progress", (event) => report(event.loaded))
      xhr.addEventListener("load", () => {
        const type = xhr.getResponseHeader("content-type")
        const empty = [204, 205, 304].includes(xhr.status)
        resolve(
          new Response(empty ? null : xhr.responseText, {
            status: xhr.status,
            headers: type ? { "content-type": type } : undefined,
          }),
        )
      })
      xhr.addEventListener("error", () => reject(new TypeError("Upload failed")))
      xhr.addEventListener("abort", () => reject(new DOMException("Upload aborted", "AbortError")))
      signal?.addEventListener("abort", () => xhr.abort(), { once: true })
      // SAFETY: only `experimental.file.write` uses this fetch, and its body is the File it was given.
      xhr.send((init?.body ?? null) as XMLHttpRequestBodyInit | null)
    })

  // Bun's fetch type carries preconnect; the browser never calls it.
  return Object.assign(send, { preconnect: () => {} })
}
