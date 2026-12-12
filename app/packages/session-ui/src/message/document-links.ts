// MultiCode: local models often write a finished file's path as plain text, or alone in a code fence, and neither can
// be clicked. Once an answer is complete, such paths become inline code, which Markdown turns into a file link when the
// file exists.

// A Windows path from its drive to the first extension that ends it. Folder and file names may have spaces
// (`C:\Users\a\Documents\기본 프로젝트\generated\동의서.hwpx`).
const PATH = String.raw`[A-Za-z]:[\\/](?:[^\\/:*?"<>|\r\n\`]+[\\/])*[^\\/:*?"<>|\r\n\`]*?\.[A-Za-z][A-Za-z0-9]{1,7}`

const FENCE = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)$/

const ONLY_PATH = new RegExp(`^${PATH}$`)

// Only after a space or an opening mark, and only where the name ends: not inside a word, a link or inline code.
const IN_TEXT = new RegExp(String.raw`(^|[\s(\["'*:])(${PATH})(?=$|[\s)\]"'*,;.!?]|[\uac00-\ud7a3])`, "g")

// A link to a path with spaces is not a link in Markdown unless its address is in angle brackets.
const LINK = new RegExp(String.raw`\]\((${PATH})\)`, "g")

/** Marks the file paths in a finished answer, leaving code blocks, inline code and web links as they are. */
export function markDocumentPaths(text: string) {
  if (!/[A-Za-z]:[\\/]/.test(text)) return text
  const out: string[] = []
  const lines = text.split("\n")

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? ""
    const fence = line.match(FENCE)

    if (!fence) {
      out.push(markLine(line))
      continue
    }

    const marker = fence[1] ?? ""

    const closes = (value: string) => {
      const end = value.match(FENCE)

      return !!end && (end[1] ?? "").startsWith(marker) && !(end[2] ?? "").trim()
    }

    const rest = lines.slice(index + 1)
    const length = rest.findIndex(closes)

    // An open fence runs to the end of the text.
    if (length === -1) return [...out, ...lines.slice(index)].join("\n")

    const body = rest.slice(0, length).map((item) => item.trim())
    const paths = body.filter(Boolean)

    if (paths.length > 0 && paths.every((item) => ONLY_PATH.test(item)))
      // Blank lines keep each path a paragraph of its own, apart from the text around the fence.
      out.push("", ...paths.flatMap((item) => [`\`${item}\``, ""]))
    else out.push(...lines.slice(index, index + length + 2))
    index += length + 1
  }

  return out.join("\n")
}

function markLine(line: string) {
  // Indented code stays code.
  if (/^(?: {4}|\t)/.test(line) && !/^\s*(?:[-*+]|\d+[.)])\s/.test(line) && !ONLY_PATH.test(line.trim())) return line

  // Odd pieces are inline code.
  return line
    .split(/(`+[^`]*`+)/)
    .map((piece, index) => {
      if (index % 2 === 1) return piece

      return piece
        .replace(LINK, (_, path: string) => `](<${path.replaceAll("\\", "/")}>)`)
        .replace(IN_TEXT, (_, before: string, path: string) => `${before}\`${path}\``)
    })
    .join("")
}
