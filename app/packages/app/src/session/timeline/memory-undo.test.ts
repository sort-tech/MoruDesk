import { describe, expect, test } from "bun:test"
import { createMemoryUndo } from "./memory-undo"

const target = { directory: null, text: "보고서는 표로" }

function setup(initial: string[]) {
  const store = { texts: initial, reads: 0, errors: [] as unknown[], fail: false }
  const memory = createMemoryUndo({
    read: async () => {
      store.reads++
      return [{ directory: null, entries: store.texts.map((text) => ({ text })) }]
    },
    remove: async (item) => {
      if (store.fail || !store.texts.includes(item.text)) throw new Error("gone")
      store.texts = store.texts.filter((text) => text !== item.text)
    },
    onError: (error) => store.errors.push(error),
  })
  return { memory, store }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

describe("memory undo", () => {
  test("offers to cancel only what is still remembered", async () => {
    const { memory } = setup([target.text])
    expect(memory.state(target)).toBeUndefined()
    memory.refresh()
    await settle()
    expect(memory.state(target)).toBe("kept")
    expect(memory.state({ directory: "/work", text: target.text })).toBe("gone")
  })

  test("cancels once, and shows it again when it is saved again", async () => {
    const { memory, store } = setup([target.text])
    memory.refresh()
    await settle()
    const removing = memory.undo(target)
    expect(memory.state(target)).toBe("removing")
    void memory.undo(target)
    await removing
    expect(memory.state(target)).toBe("undone")
    expect(store).toMatchObject({ texts: [], errors: [] })

    store.texts = [target.text]
    memory.refresh()
    await settle()
    expect(memory.state(target)).toBe("kept")
  })

  test("a failure says so and leaves what the server has", async () => {
    const { memory, store } = setup([target.text])
    memory.refresh()
    await settle()
    store.fail = true
    await memory.undo(target)
    expect(memory.state(target)).toBe("kept")

    store.texts = []
    await memory.undo(target)
    expect(memory.state(target)).toBe("gone")
    expect(store.errors).toHaveLength(2)
  })

  test("asks once more when something changes while an answer is on its way", async () => {
    const { memory, store } = setup([])
    memory.refresh()
    store.texts = [target.text]
    memory.refresh()
    memory.refresh()
    await settle()
    expect(store.reads).toBe(2)
    expect(memory.state(target)).toBe("kept")
  })
})
