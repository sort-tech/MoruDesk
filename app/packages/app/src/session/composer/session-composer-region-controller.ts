import type { Accessor } from "solid-js"
import type { SessionRequestModel } from "../requests/model"

export function createSessionComposerRegionController(input: {
  state: SessionRequestModel
  parentID: Accessor<string | undefined>
  /** MoruDesk: a script's subagent the script is done with. The server takes no more prompts for it. */
  closed: Accessor<boolean>
  centered: Accessor<boolean>
  onResponseSubmit: () => void
  openParent: () => void
  focusPrompt: () => void
  setPromptRef: (el: HTMLDivElement) => void
  setDockRef: (el: HTMLDivElement) => void
}) {
  return {
    state: input.state,
    centered: input.centered,
    onResponseSubmit: input.onResponseSubmit,
    openParent: input.openParent,
    focusPrompt: input.focusPrompt,
    setPromptRef: input.setPromptRef,
    setDockRef: input.setDockRef,
    parentID: input.parentID,
    child: () => !!input.parentID(),
    composer: () => !input.state.blocked() && !input.closed(),
  }
}

export type SessionComposerRegionController = ReturnType<typeof createSessionComposerRegionController>
