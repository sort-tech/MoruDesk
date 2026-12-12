import { parsePathLineSuffix } from "@opencode/util/path"

// Common files with no extension. Anything else needs a `.` or `/` to look like a file.
const fileNames = new Set([
  "CHANGELOG",
  "CODEOWNERS",
  "Containerfile",
  "Dockerfile",
  "Gemfile",
  "Justfile",
  "LICENSE",
  "Makefile",
  "Procfile",
  "README",
  "Rakefile",
  "Vagrantfile",
])

// MultiCode: office documents are often named with spaces (`generated/지역별 매출.xlsx`), so a path may hold spaces when
// it starts at a drive or ends with a document's extension. A command that only mentions a file does neither.
const DRIVE_PATH = /^[a-z]:[\\/][^:*?"<>|`]+\.[a-z0-9]+$/i

const DOCUMENT_PATH =
  /^[^:*?"<>|`;=]+\.(?:hwpx?|docx?|rtf|odt|xlsx?|xlsb|ods|csv|pptx?|odp|pdf|md|txt|html?|svg|png|jpe?g|gif|webp)$/i

/**
 * `url` for an http(s) URL, `path` for anything that could name a file. A `path` only becomes a link once the host
 * confirms the file exists, so this stays a cheap syntax check.
 */
export function inlineCodeKind(text: string): "path" | "url" | undefined {
  if (/^https?:\/\//i.test(text)) return "url"

  if (/ /.test(text) && !/[^\S ]/.test(text) && !/^[\\/]{2}/.test(text))
    return DRIVE_PATH.test(text) || DOCUMENT_PATH.test(text) ? "path" : undefined

  if (!text || /\s/.test(text) || /^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return

  // Code, globs and markup, not paths.
  if (/[{}<>"'`;=|&*,]/.test(text)) return

  // A network share (`\\host\share`) would make the server connect to the host just to check it.
  if (/^[\\/]{2}/.test(text)) return

  const path = parsePathLineSuffix(text).path

  if (fileNames.has(path)) return "path"

  if (/[./\\]/.test(path) && /[a-z]/i.test(path)) return "path"
}
