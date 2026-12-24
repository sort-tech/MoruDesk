import { describe, expect, test } from "bun:test"
import type { SubagentStatus } from "../subagent-status"
import { subagentPanelCounts, subagentPanelRows, type SubagentNode } from "./subagent-panel-rows"

const node = (id: string, parentID: string, created: number, status: SubagentStatus): SubagentNode => ({
  id,
  parentID,
  created,
  status,
})

const nodes = [
  node("daegu", "main", 3, "attention"),
  node("busan", "main", 1, "waiting"),
  node("seoul", "main", 2, "running"),
  node("haeundae", "busan", 4, "waiting"),
  node("seomyeon", "busan", 5, "running"),
  node("dalmaji", "haeundae", 6, "queued"),
]

const rows = (current: string, list = nodes) => {
  const view = subagentPanelRows({ root: "main", current, nodes: list })

  return [view.path.join(" › "), ...view.rows.map((row) => `${"  ".repeat(row.depth)}${row.id} +${row.more}`)]
}

describe("subagentPanelRows", () => {
  test("the main session lists its own subagents and counts the rest", () => {
    expect(rows("main")).toEqual(["", "busan +3", "seoul +0", "daegu +0"])
  })

  test("a subagent lists its siblings, with its own subagents under it", () => {
    expect(rows("busan")).toEqual(["main", "busan +0", "  haeundae +1", "  seomyeon +0", "seoul +0", "daegu +0"])
  })

  test("deeper down, only the way back is left of those above", () => {
    expect(rows("haeundae")).toEqual(["main › busan", "haeundae +0", "  dalmaji +0", "seomyeon +0"])
    expect(rows("dalmaji")).toEqual(["main › busan › haeundae", "dalmaji +0"])
  })

  test("those made in the same moment keep the order they were made in", () => {
    expect(rows("main", [node("ses_1", "main", 1, "running"), node("ses_2", "main", 1, "running")])).toEqual([
      "",
      "ses_2 +0",
      "ses_1 +0",
    ])
  })

  test("a finished one is not counted, but what still runs below it is", () => {
    const list = [node("busan", "main", 1, "waiting"), node("haeundae", "busan", 2, "failed")]

    expect(rows("main", list)).toEqual(["", "busan +0"])
    expect(rows("main", [...list, node("dalmaji", "haeundae", 3, "running")])).toEqual(["", "busan +1"])
  })

  test("a parent loop in broken data ends", () => {
    expect(rows("a", [node("a", "b", 1, "running"), node("b", "a", 2, "running")])[0]).toBe("a › b")
  })
})

test("counts the conversation's work", () => {
  expect(subagentPanelCounts([...nodes.map((item) => item.status), "failed", undefined])).toEqual({
    running: 2,
    attention: 1,
    queued: 1,
    unfinished: 6,
  })
})
