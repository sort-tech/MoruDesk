import { expect, test } from "bun:test"
import { Token } from "@opencode/core/util/token"

test("counts Korean, Chinese and Japanese characters as one token each", () => {
  expect(Token.estimate("가".repeat(1_000))).toBe(1_000)
  expect(Token.estimate("漢かカ。，".repeat(100))).toBe(500)
  // Decomposed Hangul, as macOS writes file names.
  expect(Token.estimate("가".normalize("NFD"))).toBe(2)
})

test("keeps four characters per token for everything else", () => {
  expect(Token.estimate("")).toBe(0)
  expect(Token.estimate("x".repeat(4_000))).toBe(1_000)
  expect(Token.estimate("예산 total 1,200")).toBe(5)
})
