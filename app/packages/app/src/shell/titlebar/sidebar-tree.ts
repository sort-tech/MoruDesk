import { createSignal } from "solid-js"

// MoruDesk: whether the side bar shows the open conversation with its subagents. While it does not, as in a narrow
// window or with the side bar closed, they are listed above the composer instead.
export const [sidebarTreeShown, setSidebarTreeShown] = createSignal(false)
