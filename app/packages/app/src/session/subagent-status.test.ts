import { describe, expect, test } from "bun:test"
import type { JobInfo } from "@opencode/client/promise"
import { liveSubagentStatuses, subagentTitle } from "./subagent-status"

const parents = new Map([
  ["busan", "main"],
  ["seoul", "main"],
  ["haeundae", "busan"],
  ["dalmaji", "haeundae"],
])

const subagent = (childSessionID: string, queued = false): JobInfo => ({
  id: `job_${childSessionID}`,
  kind: "subagent",
  sessionID: parents.get(childSessionID) ?? "main",
  childSessionID,
  agent: "general",
  description: childSessionID,
  status: "running",
  time: { started: 0 },
  queued,
})

const shell = (sessionID: string): JobInfo => ({
  id: `job_sh_${sessionID}`,
  kind: "shell",
  sessionID,
  shellID: "sh",
  command: "sleep 60",
  status: "running",
  time: { started: 0 },
})

const statuses = (input: { jobs?: JobInfo[]; running?: string[]; asking?: string[]; known?: string[] }) =>
  Object.fromEntries(
    liveSubagentStatuses({
      jobs: input.jobs ?? [],
      running: input.running ?? [],
      asking: input.asking ?? [],
      parent: (id) => (input.known && !input.known.includes(id) ? undefined : parents.get(id)),
    }),
  )

describe("liveSubagentStatuses", () => {
  test("a subagent that is done talking waits while one below it runs, at any depth", () => {
    expect(
      statuses({ jobs: [subagent("busan"), subagent("haeundae"), subagent("dalmaji")], running: ["dalmaji"] }),
    ).toEqual({ main: "waiting", busan: "waiting", haeundae: "waiting", dalmaji: "running" })
  })

  test("a queued subagent is queued, and what started it waits for it", () => {
    expect(statuses({ jobs: [subagent("busan"), subagent("haeundae", true)] })).toEqual({
      main: "waiting",
      busan: "waiting",
      haeundae: "queued",
    })
  })

  test("places a subagent whose session is not loaded by its job", () => {
    const jobs = [subagent("busan"), subagent("haeundae"), subagent("dalmaji", true)]

    expect(statuses({ jobs, known: ["busan"] })).toEqual(statuses({ jobs }))
  })

  test("an answer the user owes shows on the asking subagent and on every one above it", () => {
    expect(
      statuses({
        jobs: [subagent("busan"), subagent("seoul"), subagent("haeundae")],
        running: ["busan", "seoul", "haeundae"],
        asking: ["haeundae"],
      }),
    ).toEqual({ main: "attentionBelow", busan: "attentionBelow", seoul: "running", haeundae: "attention" })
  })

  // Its last report below has settled and its own next turn has not started yet.
  test("never reads as done while its job goes on", () => {
    expect(statuses({ jobs: [subagent("busan")] }).busan).toBe("running")
  })

  test("a subagent the user talks to runs without a job", () => {
    expect(statuses({ running: ["busan"] }).busan).toBe("running")
  })

  test("only commands left", () => {
    expect(statuses({ jobs: [shell("busan")] })).toEqual({ busan: "background" })
    expect(statuses({ jobs: [shell("busan")], running: ["busan"] }).busan).toBe("running")
  })

  test("has nothing for one that is done", () => {
    expect(statuses({ jobs: [subagent("seoul")] }).busan).toBeUndefined()
  })
})

test("only a subagent is called by its title", () => {
  expect(subagentTitle({ title: "부산 조사", parentID: "main" })).toBe("부산 조사")
  expect(subagentTitle({ title: "지점별 매출 조사" })).toBeUndefined()
  expect(subagentTitle(undefined)).toBeUndefined()
})
