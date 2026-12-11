// MoruDesk: bug reports and feedback go to GitHub issues in the MoruDesk repository, through its issue forms
// (.github/ISSUE_TEMPLATE in that repository). The repository is public, so the error text put into a link has keys,
// addresses, e-mail addresses and user names masked first.

export const ISSUE_REPOSITORY = "sort-tech/MoruDesk"

/** GitHub keeps links to about 8 KB. The error text is cut by its encoded length: a Korean character takes 9 bytes. */
const MAX_ENCODED_ERROR = 6000

export function issueFormUrl(template: "bug_report.yml" | "feature_request.yml") {
  return `https://github.com/${ISSUE_REPOSITORY}/issues/new?template=${template}`
}

const TLDS = "dev|com|net|org|io|ai|kr|co|app|cloud|local|internal|lan|corp"

/** Masks what should not reach a public issue: keys and tokens, hosts and IP addresses, e-mail and user names. */
export function maskPrivate(text: string) {
  return (
    text
      .replace(/\bsk-[A-Za-z0-9_-]{6,}/g, "sk-***")
      .replace(/\b(Authorization|Proxy-Authorization)(["']?\s*[:=]\s*["']?)((?:Basic|Bearer|Token|Digest)\s+)?[^\s"',;]+/gi, "$1$2$3***")
      .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, "$1 ***")
      // KEY=..., X-API-Key: ..., "apiKey": "...", access_token=...
      .replace(/\b([A-Z0-9_-]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD)[A-Z0-9_-]*)(["']?\s*[:=]\s*["']?)[^\s"',;&]+/gi, "$1$2***")
      .replace(/([?&](?:key|api[_-]?key|token|access[_-]?token|sig|signature|password|secret|code)=)[^&\s"'#]+/gi, "$1***")
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "***@***")
      .replace(/\b(https?|wss?):\/\/[^\s/"'<>)]+/gi, "$1://***")
      .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, "x.x.x.x")
      .replace(new RegExp(`\\b(?:[a-z0-9-]+\\.)+(?:${TLDS})\\b(?::\\d+)?`, "gi"), "***")
      // User names in home folders: C:\Users\<name>, /Users/<name>, /home/<name>.
      // A name with a space ("Hong Gildong") is masked up to the next folder separator.
      .replace(/([A-Za-z]:[\\/]+Users[\\/]+)(?:[^\\/\r\n"']+(?=[\\/])|[^\\/\s"']+)/gi, "$1<user>")
      .replace(/(\/(?:Users|home)\/)(?:[^/\r\n"']+(?=\/)|[^/\s"']+)/g, "$1<user>")
  )
}

/** A GitHub issue form link with the title, error text, version and OS filled in (masked). */
export function bugReportUrl(input: { error: string; version?: string; os?: string }) {
  const masked = maskPrivate(input.error.trim())
  const error = fitEncoded(masked, MAX_ENCODED_ERROR)
  const first = error.split("\n").find((line) => line.trim()) ?? ""
  const params = new URLSearchParams({ template: "bug_report.yml", title: `[앱 오류] ${first.slice(0, 80)}`, error })
  if (input.version) params.set("version", input.version)
  if (input.os) params.set("os", input.os)
  return `https://github.com/${ISSUE_REPOSITORY}/issues/new?${params}`
}

/** The longest start of `text` whose URL encoding fits in `limit` characters, marked with "…" when cut. */
export function fitEncoded(text: string, limit: number) {
  if (encodeURIComponent(text).length <= limit) return text
  let low = 0
  let high = text.length
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (encodeURIComponent(text.slice(0, middle) + "\n…").length <= limit) low = middle
    else high = middle - 1
  }
  // Never end on half of a surrogate pair.
  const end = /[\uD800-\uDBFF]/.test(text[low - 1] ?? "") ? low - 1 : low
  return text.slice(0, end) + "\n…"
}
