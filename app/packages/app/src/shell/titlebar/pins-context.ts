import { createContext } from "solid-js"
import type { PinRef } from "@/shell/tabs/pins"

/**
 * MultiCode: pin, unpin and check one session, for the side tab rows' … menu. Its own module so the tab row needs no
 * import of the pinned area, which imports the tab row.
 */
export type PinActions = {
  pinned: (ref: PinRef) => boolean
  pin: (ref: PinRef) => void
  unpin: (ref: PinRef) => void
}

export const PinActionsContext = createContext<PinActions>()
