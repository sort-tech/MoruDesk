import { expect, test } from "bun:test"
import { transitionSidePlace } from "./side-place"

test("session info takes the side region's place and gives it back", () => {
  const covered = transitionSidePlace({ side: true }, "info", true)

  expect(covered).toEqual({ side: false, info: true, covered: true })
  expect(transitionSidePlace(covered, "info", true)).toEqual(covered)
  expect(transitionSidePlace(covered, "info", false)).toEqual({ side: true, info: false, covered: false })
})

test("session info opened alone closes to the conversation", () => {
  const alone = transitionSidePlace({}, "info", true)

  expect(alone).toEqual({ side: false, info: true, covered: false })
  expect(transitionSidePlace(alone, "info", false)).toEqual({ side: false, info: false, covered: false })
})

test("opening the side region closes session info", () => {
  expect(transitionSidePlace({ info: true, covered: true }, "side", true)).toEqual({
    side: true,
    info: false,
    covered: false,
  })
})

test("a covered side region that closes does not come back", () => {
  const closed = transitionSidePlace({ info: true, covered: true }, "side", false)

  expect(closed).toEqual({ side: false, info: true, covered: false })
  expect(transitionSidePlace(closed, "info", false).side).toBe(false)
})
