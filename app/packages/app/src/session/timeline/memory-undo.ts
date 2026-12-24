import type { MemorySource, MemoryTarget } from "@opencode/session-ui/context"
import { createSignal } from "solid-js"

type Groups = readonly { readonly directory: string | null; readonly entries: readonly { readonly text: string }[] }[]

const key = (target: MemoryTarget) => JSON.stringify([target.directory, target.text])

/**
 * MoruDesk: lets a conversation's "Remembered" rows cancel what they saved. What is remembered now decides whether a
 * row can still be cancelled, since Settings, other conversations and other programs change it too.
 */
export function createMemoryUndo(input: {
  readonly read: () => Promise<Groups>
  readonly remove: (target: MemoryTarget) => Promise<unknown>
  readonly onError: (error: unknown) => void
}): MemorySource & { readonly used: () => boolean } {
  const [known, setKnown] = createSignal<ReadonlySet<string>>()
  const [removing, setRemoving] = createSignal<ReadonlySet<string>>(new Set())
  const [undone, setUndone] = createSignal<ReadonlySet<string>>(new Set())
  const loading = { active: false, again: false }

  const refresh = async (): Promise<void> => {
    // A memory saved while an answer is on its way may be missing from it, so ask once more.
    if (loading.active) {
      loading.again = true
      return
    }
    loading.active = true
    const groups = await input.read().catch(() => undefined)
    loading.active = false
    if (groups)
      setKnown(
        new Set(
          groups.flatMap((group) =>
            group.entries.map((entry) => key({ directory: group.directory, text: entry.text })),
          ),
        ),
      )
    if (!loading.again) return
    loading.again = false
    await refresh()
  }

  return {
    /** Whether any row has asked, so that nothing is read for conversations without one. */
    used: () => known() !== undefined,
    state: (target) => {
      const id = key(target)
      if (removing().has(id)) return "removing"
      if (known()?.has(id)) return "kept"
      if (undone().has(id)) return "undone"
      return known() ? "gone" : undefined
    },
    refresh: () => void refresh(),
    undo: async (target) => {
      const id = key(target)
      if (removing().has(id)) return
      setRemoving((current) => new Set(current).add(id))
      try {
        await input.remove(target)
        setUndone((current) => new Set(current).add(id))
        setKnown((current) => new Set([...(current ?? [])].filter((item) => item !== id)))
      } catch (error) {
        input.onError(error)
        await refresh()
      } finally {
        setRemoving((current) => new Set([...current].filter((item) => item !== id)))
      }
    },
  }
}
