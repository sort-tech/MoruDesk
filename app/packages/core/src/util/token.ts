export * as Token from "./token.js"

const CHARS_PER_TOKEN = 4

/**
 * MoruDesk: Hangul, Han and kana, with their punctuation and full-width forms, count as one token each. At 4 characters
 * per token a Korean text came out at a quarter of its size, so compaction sent requests the model could not take and
 * kept four times the recent conversation it meant to. Measured with Claude Sonnet 5.5: 0.95 Hangul characters per
 * token, 3.6 for English.
 */
const isWide = (code: number) =>
  code >= 0x1100 &&
  (code <= 0x11ff ||
    (code >= 0x2e80 && code <= 0x9fff) ||
    (code >= 0xa960 && code <= 0xa97f) ||
    (code >= 0xac00 && code <= 0xd7ff) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xff00 && code <= 0xffef))

export const estimate = (input: string) => {
  let wide = 0
  for (let index = 0; index < input.length; index++) if (isWide(input.charCodeAt(index))) wide++
  return Math.round(wide + (input.length - wide) / CHARS_PER_TOKEN)
}
