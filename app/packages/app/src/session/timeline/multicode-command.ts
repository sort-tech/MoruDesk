// MultiCode: MultiCode's command templates wrap their model-facing instructions in <multicode-instructions>. The
// transcript shows only what the user typed, as `/command request`, and the model still reads the whole text.
const BLOCK = /<multicode-instructions(?:\s+command="([^"]*)")?\s*>[\s\S]*?<\/multicode-instructions>/
const LABEL = /^(요청|내용|대상|Request|Content|Target)\s*:\s*/

/** The text to show for a MultiCode command message, or undefined for any other message. */
export function parseMultiCodeCommand(text: string) {
  const match = BLOCK.exec(text)

  if (!match) return undefined
  const request = text.replace(BLOCK, "").trim().replace(LABEL, "").trim()
  const command = match[1] ? `/${match[1]}` : ""

  return [command, request].filter(Boolean).join(" ") || undefined
}
