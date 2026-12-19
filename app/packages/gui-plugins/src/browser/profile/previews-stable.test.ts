import { describe, expect, test } from "bun:test"
import type { Session } from "electron"
import { createPreviews } from "./previews"
import { previewKey } from "../workspace-pages"
import type { PreviewSource } from "../workspace-file"

function fakeSession() {
  const cleared: string[] = []
  const session = {
    protocol: { handle() {}, unhandle() {} },
    clearStorageData: async (options: { origin: string }) => void cleared.push(options.origin),
  } as unknown as Session

  return { session, cleared }
}

const source = { type: "artifact", id: "a", read: async () => new Response() } as PreviewSource

describe("preview origins", () => {
  test("the same file always gets the same key and different files never share one", () => {
    expect(previewKey("C:/w", "todo.html")).toBe(previewKey("C:/w", "todo.html"))
    expect(previewKey("C:/w", "todo.html")).not.toBe(previewKey("C:/w", "notes.html"))
    expect(previewKey("C:/w", "todo.html")).not.toBe(previewKey("C:/x", "todo.html"))
    expect(previewKey("C:/w", "todo.html")).toMatch(/^f[0-9a-f]{40}$/)
  })

  test("a keyed file keeps its storage when released and reopened under the same origin", () => {
    const { session, cleared } = fakeSession()
    const previews = createPreviews(session, new AbortController().signal, {} as never)
    const key = previewKey("C:/w", "todo.html")

    const first = previews.grant(source, new AbortController().signal, key)
    first.release()
    first.release()
    const second = previews.grant(source, new AbortController().signal, key)

    expect(second.host).toBe(first.host)
    expect(cleared).toEqual([])
  })

  test("two tabs of one file share one origin", () => {
    const { session, cleared } = fakeSession()
    const previews = createPreviews(session, new AbortController().signal, {} as never)
    const key = previewKey("C:/w", "todo.html")

    const a = previews.grant(source, new AbortController().signal, key)
    const b = previews.grant(source, new AbortController().signal, key)
    a.release()
    b.release()

    expect(b.host).toBe(a.host)
    expect(cleared).toEqual([])
  })

  test("an unkeyed grant still gets a fresh origin whose storage is cleared", () => {
    const { session, cleared } = fakeSession()
    const previews = createPreviews(session, new AbortController().signal, {} as never)

    const grant = previews.grant(source, new AbortController().signal)
    grant.release()

    expect(cleared).toEqual([`oc-preview://${grant.host}`])
  })
})
