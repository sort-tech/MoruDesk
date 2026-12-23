import { expect, test } from "bun:test"
import { gatewayModelNames, isGatewayProvider } from "./gateway-models"

const names = (...ids: string[]) => [...gatewayModelNames(ids.map((id) => ({ id, name: id }))).values()]

test("drops the site prefix from gateway model names", () => {
  expect(names("gb-sonnet", "GB-qwen3.8", "sy_gemma", "gb gpt-oss")).toEqual(["sonnet", "qwen3.8", "gemma", "gpt-oss"])
})

test("keeps names that only look prefixed", () => {
  expect(names("yi-34b", "o3-mini", "gpt-oss", "glm-5", "gb-")).toEqual([
    "yi-34b",
    "o3-mini",
    "gpt-oss",
    "glm-5",
    "gb-",
  ])
})

test("keeps the prefixes of models that would share a name", () => {
  expect(names("gb-gpt-oss", "sy-gpt-oss", "gb-sonnet")).toEqual(["gb-gpt-oss", "sy-gpt-oss", "sonnet"])
  expect(names("gb-sonnet", "sonnet")).toEqual(["gb-sonnet", "sonnet"])
})

test("recognizes the LiteLLM gateway", () => {
  expect(isGatewayProvider("litellm")).toBe(true)
  expect(isGatewayProvider("anthropic")).toBe(false)
})
