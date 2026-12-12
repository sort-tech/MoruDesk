import { expect, test } from "bun:test"
import { providerProblem } from "./provider-problem"

test("names the problems a person can act on", () => {
  expect(providerProblem({ type: "provider.transport", message: "ECONNREFUSED: Unable to connect." })).toBe(
    "unreachable",
  )
  expect(providerProblem({ type: "provider.auth", message: "Authentication Error, No api key passed in." })).toBe("key")
  expect(providerProblem({ type: "provider.no-route", message: "Model unavailable" })).toBe("model")
  expect(providerProblem({ type: "unknown", message: "boom" })).toBe("other")
})

test("leaves alone what already has its own words", () => {
  expect(providerProblem(undefined)).toBeUndefined()
  expect(providerProblem({ type: "provider.free-limit", message: "Free usage limit reached." })).toBeUndefined()
  expect(providerProblem({ type: "provider.content-filter", message: "Blocked" })).toBeUndefined()
  expect(providerProblem({ type: "provider.internal", message: "모델이 빈 답을 보냈습니다." })).toBeUndefined()
})
