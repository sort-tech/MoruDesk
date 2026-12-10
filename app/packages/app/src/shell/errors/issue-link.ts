// MoruDesk: bug reports and feedback go to GitHub issues in the MoruDesk repository, through its issue forms
// (.github/ISSUE_TEMPLATE in that repository). The repository is public, so the error text put into a link has keys,
// addresses, e-mail addresses and user names masked first.

export const ISSUE_REPOSITORY = "sort-tech/MoruDesk"

/** GitHub keeps links to about 8 KB; the error text stays well under that once encoded. */
const MAX_ERROR_LENGTH = 3000

export function issueFormUrl(template: "bug_report.yml" | "feature_request.yml") {
  return `https://github.com/${ISSUE_REPOSITORY}/issues/new?template=${template}`
}

const TLDS = "dev|com|net|org|io|ai|kr|co|app|cloud|local|internal|lan|corp"

/** Masks what should not reach a public issue: keys and tokens, hosts and IP addresses, e-mail and user names. */
export function maskPrivate(text: string) {
  return (
    text
      .replace(/\bsk-[A-Za-z0-9_-]{6,}/g, "sk-***")
      .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer ***")
      .replace(/\b([A-Z0-9_]*(?:API_?KEY|TOKEN|SECRET|PASSWORD)[A-Z0-9_]*)(["']?\s*[:=]\s*["']?)[^\s"',;]+/gi, "$1$2***")
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "***@***")
      .replace(/\b(https?|wss?):\/\/[^\s/"'<>)]+/gi, "$1://***")
      .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, "x.x.x.x")
      .replace(new RegExp(`\\b(?:[a-z0-9-]+\\.)+(?:${TLDS})\\b(?::\\d+)?`, "gi"), "***")
      // User names in home folders: C:\Users\<name>, /Users/<name>, /home/<name>.
      .replace(/([A-Za-z]:[\\/]+Users[\\/]+)[^\\/\s"']+/gi, "$1<user>")
      .replace(/(\/(?:Users|home)\/)[^/\s"']+/g, "$1<user>")
  )
}

/** A GitHub issue form link with the title, error text, version and OS filled in (masked). */
export function bugReportUrl(input: { error: string; version?: string; os?: string }) {
  const masked = maskPrivate(input.error.trim())
  const error = masked.length > MAX_ERROR_LENGTH ? masked.slice(0, MAX_ERROR_LENGTH) + "\n…" : masked
  const first = error.split("\n").find((line) => line.trim()) ?? ""
  const params = new URLSearchParams({ template: "bug_report.yml", title: `[앱 오류] ${first.slice(0, 80)}`, error })
  if (input.version) params.set("version", input.version)
  if (input.os) params.set("os", input.os)
  return `https://github.com/${ISSUE_REPOSITORY}/issues/new?${params}`
}
