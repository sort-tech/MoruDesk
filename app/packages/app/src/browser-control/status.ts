import { makeEventListener } from "@solid-primitives/event-listener"
import { createEffect, createMemo, createSignal, on, onCleanup, type Accessor } from "solid-js"
import type { BrowserControlStatus, Platform } from "@/runtime/platform/platform"
import { browserControlRequest } from "./intent"

const POLL_MS = 2_000

const OFFLINE_POLL_MS = 30_000

/** What to show for a status; undefined when there is nothing to set up here. */
export function browserControlView(status: BrowserControlStatus | undefined) {
  if (!status?.available) return

  if (status.running) return status.state === "extension" ? ("adding" as const) : ("installing" as const)

  if (status.state === "ready") return "ready" as const

  if (!status.online) return "offline" as const

  if (status.error) return "failed" as const

  return status.state
}

export type BrowserControlView = NonNullable<ReturnType<typeof browserControlView>>

/** MoruDesk: the setup of browser control on this PC. Asks for it only while `wanted`. */
export function createBrowserControl(control: Platform["browserControl"], wanted: Accessor<boolean>) {
  // Signals, not a resource: a resource would blank the chat behind its Suspense boundary while it loads.
  const [status, setStatus] = createSignal<BrowserControlStatus>()
  let asked = 0

  const refresh = async () => {
    if (!control || !wanted()) return
    const turn = ++asked
    const next = await control.status().catch(() => undefined)

    if (turn === asked) setStatus(next)
  }

  const view = () => (wanted() ? browserControlView(status()) : undefined)

  onCleanup(() => asked++)
  createEffect(on(wanted, () => void refresh()))

  // Settings is a window of its own, and the extension is added in the browser: look again on the way back.
  makeEventListener(window, "focus", () => void refresh())

  createEffect(() => {
    // Each answer starts the next wait.
    const wait = status()?.running ? POLL_MS : view() === "offline" ? OFFLINE_POLL_MS : undefined

    if (!wait) return
    const timer = setTimeout(() => void refresh(), wait)
    onCleanup(() => clearTimeout(timer))
  })

  return {
    view,
    detail: () => (view() === "failed" ? status()?.error : undefined),
    /** The button to show, if pressing it can help. */
    action: () => {
      const current = view()

      if (current === "extension") return "connect" as const

      if (current === "off") return "install" as const

      if (current === "failed") return status()?.state === "extension" ? ("connect" as const) : ("install" as const)
    },
    install: () => void control?.install().then(refresh),
  }
}

/** The setup as the chat offers it: only for a request that needs it, until that is closed or another follows. */
export function createBrowserControlOffer(
  platform: Platform["browserControl"],
  messages: Accessor<Parameters<typeof browserControlRequest>[0]>,
) {
  const [closed, setClosed] = createSignal<string>()
  // The request whose setup was offered; only that one is told to send again.
  const [offered, setOffered] = createSignal<string>()

  const request = createMemo(() => {
    const id = browserControlRequest(messages())

    return id === closed() ? undefined : id
  })

  const control = createBrowserControl(platform, () => request() !== undefined)

  createEffect(() => {
    const view = control.view()

    if (view && view !== "ready") setOffered(request())
  })

  return {
    ...control,
    view: () => {
      const view = control.view()

      return view === "ready" && offered() !== request() ? undefined : view
    },
    close: () => setClosed(request()),
  }
}
