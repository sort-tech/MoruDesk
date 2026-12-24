// MoruDesk: until 1.0.15 the app wrote its own instructions into the user's AGENTS.md. Now they are in MORUDESK.md, and
// this takes them out of an AGENTS.md someone had added to, so they are not sent twice or left behind out of date.
import { createHash } from "node:crypto"

/** Every line shipped up to 1.0.15, trimmed, as the start of its SHA-256. Complete: later ones come from `base`. */
const SHIPPED = new Set(
  `
  89e8b028c516 6647570b3727 daf8f01a4f16 d94e033b8756 04f70e991004 dafde71215bc 17f08f6f631b c465669c9ca5
  f95ff66ca71b 3e3ad7a1f4f8 35912c075d64 54237bd754d0 76d64b2e4b2e 8730b4786568 800782516375 ab1b6f07557d
  9f0bded66b5e 804fef158fa6 79ee35e6c184 2a8eaa30bded 676d15e94475 dc0c573e6f18 d8dea084b2c0 c0fbe7975832
  8873fae679ac af68ea773224 6bf93c5188bb b97cfe883550 24a15e3e27c4 b56bdb3922e6 1768ff1d8180 363e8bd1289f
  b9d0850a89c6 d86c42b31335 c73a1c6d20fe 2e957267cfa2 d10ba3eed5ff 8a2a63868d75 0c52bc32998b 4db247f1d775
  59ffdf9019cc 4473d31df93d 7be2139462fb 21743b124d53 a92ac861eb0b 79eb987a6dd9 f2423d775d17 a10aeba471cf
  ccf5458a1e44 c714ff0b6353 c0be6b089608 a1a2c2f87c1c ec977c88e9de 7359f54b5b42 be777654b8d7 5164e2dd6441
  5dc2aa18ff79 282aa9d9b560 bb5929955d43 83587e8d2f7a 1ad20f07eef8 d442a54edc18 a3c0fa5a8c65 52ae810cd2fa
  099f5030ce7d abcd89c4349b 9120e2e47f34 1a4c067306ce cd76f5cbf4dc 45e0f1688e4b 6d3005485654 08b729f738b1
  20f9f00d8a77 fa1eaa9b3b73 db60f08c000f acbe4ad61e2e 557af82f82fd ab6f5dfde00c 04cba8961981 96c41a86388a
  01243e08821c 81f52932bb4b 0e29c8def4ac 914cb959124c 3821990a2aee 422e0babed0c e3437d398806 d194b5d6f8ab
`
    .trim()
    .split(/\s+/),
)

const level = (line: string) => /^(#{1,6})\s/.exec(line)?.[1]?.length

/**
 * The part of an AGENTS.md the user wrote: a shipped heading stays only above something of theirs. `base` is what the
 * app ships now, which a PC that only had the command line until today has in its AGENTS.md.
 */
export function ownInstructions(text: string, base = "") {
  const current = new Set(base.split(/\r?\n/).map((line) => line.trim()))
  const shipped = (line: string) =>
    current.has(line.trim()) || SHIPPED.has(createHash("sha256").update(line.trim()).digest("hex").slice(0, 12))
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/)
  const kept: { line: string; heading?: number }[] = []

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!

    // A code block goes or stays whole.
    if (line.trim().startsWith("```")) {
      const close = lines.findIndex((other, at) => at > index && other.trim().startsWith("```"))
      const end = close === -1 ? lines.length - 1 : close
      const block = lines.slice(index, end + 1)
      const code = block.slice(1, close === -1 ? undefined : -1).filter((item) => item.trim() !== "")
      if (code.length === 0 || !code.every(shipped)) kept.push(...block.map((item) => ({ line: item })))
      index = end
      continue
    }

    if (line.trim() === "" || !shipped(line)) {
      kept.push({ line })
      continue
    }
    const heading = level(line)
    if (heading !== undefined) kept.push({ line, heading })
  }

  return kept
    .filter(({ heading }, index) => {
      if (heading === undefined) return true
      const rest = kept.slice(index + 1)
      const next = rest.findIndex((item) => (item.heading ?? level(item.line) ?? 7) <= heading)
      return rest
        .slice(0, next === -1 ? undefined : next)
        .some((item) => item.heading === undefined && item.line.trim() !== "")
    })
    .map(({ line }) => line)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}
