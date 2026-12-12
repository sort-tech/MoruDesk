// MoruDesk: deleting always asks the user, in every approval mode and whatever was approved before, unless the user's own
// latest message told the model to delete. Only what the user typed counts: never a file's content or the model's words.
export * as PermissionDeletion from "./deletion.js"

import { isRecord } from "@opencode/util/record"

const START = String.raw`(?:^|[\s;&|({\x60"'\\/])`
const END = String.raw`(?=$|[\s;&|)}\x60"'])`

/** Commands that remove files. A verb counts after a quote or a path too (`bash -c "rm x"`, `C:\\tools\\rm.exe`). */
const COMMAND = new RegExp(
  [
    `${START}(?:rm|rmdir|unlink|shred|del|erase|rd|ri|remove-item|rimraf|clear-recyclebin|clear-content|clc)(?:\\.exe)?${END}`,
    String.raw`\bfind\b[^;&|]*\s-delete\b`,
    String.raw`\bgit(?:\.exe)?\s[^;&|]*?(?:clean\b|reset\s[^;&|]*--hard|checkout\s+--\s|restore\s)`,
    String.raw`\brobocopy\b[^;&|]*\s/(?:mir|purge|move|mov)\b`,
  ].join("|"),
  "i",
)

/** Calls that remove files from inside a program. */
const CODE =
  /\bshutil\.rmtree\b|\bos\.(?:remove|unlink|rmdir|removedirs)\b|\bfrom\s+os\s+import\b[^\n]*\b(?:remove|unlink|rmdir)\b|\bsend2trash\b|\.(?:rm|rmSync|unlink|unlinkSync|rmdir|rmdirSync|rmtree)\s*\(|\bDirectory\]?::Delete\b|\bFile\]?::Delete\b|\.Delete\(\s*(?:\$true|\$false)?\s*\)/i

/** Whole disks: asked even when the user said to delete. */
const DISK = new RegExp(
  [
    String.raw`${START}(?:mkfs\S*|diskpart|format-volume|clear-disk)(?:\.exe)?${END}`,
    String.raw`${START}format(?:\.com)?\s+[a-z]:`,
    String.raw`\bdd\b[^;&|]*\sof=/dev/`,
  ].join("|"),
  "i",
)

/** A script whose own text is a list of shell commands. */
const SHELL_SCRIPT = /\.(?:ps1|psm1|sh|bash|bat|cmd)$/i

/** A command that only shows or lists a file does not run it. */
const VIEWER =
  /^\s*(?:cat|type|get-content|gc|more|less|head|tail|ls|dir|gci|get-childitem|grep|rg|findstr|select-string|sls|wc|stat|get-item|gi|test-path|git|diff|fc|code|notepad)\b/i
const SCRIPT = /"([^"\n]+\.(?:py|pyw|js|mjs|cjs|ts|ps1|psm1|sh|bash|bat|cmd|vbs|rb|pl))"|'([^'\n]+\.(?:py|pyw|js|mjs|cjs|ts|ps1|psm1|sh|bash|bat|cmd|vbs|rb|pl))'|([^\s"'|;&()<>]+\.(?:py|pyw|js|mjs|cjs|ts|ps1|psm1|sh|bash|bat|cmd|vbs|rb|pl))(?=$|[\s"'|;&()<>])/gi

export function command(text: string) {
  return COMMAND.test(text) || CODE.test(text) || DISK.test(text)
}

/** The script files a command runs. */
export function scripts(text: string): string[] {
  if (VIEWER.test(text)) return []
  return [...new Set([...text.matchAll(SCRIPT)].map((match) => match[1] ?? match[2] ?? match[3]!))]
}

/** The lines of a script that remove files, cut short to show in the question. */
export function lines(file: string, text: string): string[] {
  return text
    .split(/\r?\n/)
    .filter((line) => !/^\s*(?:#|\/\/|rem\s|::)/i.test(line))
    .filter((line) => CODE.test(line) || DISK.test(line) || (SHELL_SCRIPT.test(file) && COMMAND.test(line)))
    .slice(0, 5)
    .map((line) => line.trim().slice(0, 200))
}

export interface Request {
  readonly action: string
  readonly resources: readonly string[]
  readonly metadata?: Readonly<Record<string, unknown>>
}

/** What a request deletes: the commands, script lines or files. Empty when it deletes nothing. */
export function subjects(request: Request): string[] {
  if (request.action === "shell") {
    const script = request.metadata?.deletes
    return [
      ...request.resources.filter(command),
      ...(Array.isArray(script) ? script.filter((line): line is string => typeof line === "string") : []),
    ]
  }
  if (request.action !== "edit") return []
  const files = request.metadata?.files
  if (!Array.isArray(files)) return []
  return files.flatMap((item) =>
    isRecord(item) && item.status === "deleted" ? [typeof item.file === "string" ? item.file : "?"] : [],
  )
}

const ORDER =
  /(?:삭제|제거)\s*(?:해|하고|하자|하세요|하십시오|하시|바랍|바람|부탁|좀|시켜|$|[.!,~])|지워|지우고|지우세요|지우자|지우십시오|지울\s*것|없애(?!지)|비워|\b(?:delete|remove|erase|rm)\b/i
// "지우지 말고", "삭제하면 안 돼", "삭제 없이", "a.txt 빼고 다 지워줘": anything but a plain order still asks.
const EXCEPT =
  /(?:삭제|제거|지우|지워|없애|비우)[^.!?\n]{0,12}(?:지\s*(?:마|말|않)|안\s*(?:돼|되|된)|없이)|(?:안|못)\s*(?:지우|지워|삭제)|빼고|빼놓고|제외|말고|남기고|남겨|놔두|놔둬|두고|\b(?:don'?t|do\s+not|never|without|except|not)\b/i
// Asking about deleting is not an order: "지워도 돼?", "삭제해야 하나요?"
const QUESTION = /(?:삭제|제거|지우|지워|없애|비워)[^.!\n]{0,20}\?/
const NAME = /[^\s"'`,()[\]<>/\\@:]+\.[a-z][a-z0-9]{0,5}(?![a-z0-9])/gi
const EVERYTHING = /(?:^|\s)["']?(?:\.{1,2}[\\/]?\*?|[\\/]\*?|~[\\/]?\*?|\*|\*\.\*|[a-z]:[\\/]?\*?|\$(?:HOME|PWD|env:USERPROFILE)[\\/]?\*?)["']?(?=\s|$)/i

const plain = (text: string) => text.normalize("NFC").toLowerCase()

/** Whether the user's message told the model to delete these. */
export function ordered(message: string, deleted: readonly string[]) {
  const typed = message.replace(/<multicode-instructions[\s\S]*?<\/multicode-instructions>/g, "").trim()
  // A long message is mostly pasted text, so only its first and last lines are read as the user's own request.
  const text = typed.length <= 600 ? typed : `${typed.slice(0, 200)}\n${typed.slice(-200)}`
  if (!ORDER.test(text) || EXCEPT.test(text) || QUESTION.test(text)) return false
  const names = (text.match(NAME) ?? []).map(plain)
  return deleted.every((subject) => {
    if (DISK.test(subject) || EVERYTHING.test(subject)) return false
    if (names.length === 0) return true
    const target = plain(subject)
    // The user named files, so only those; a wildcard reaches more than they named.
    return names.some((name) => target.includes(name)) && (!target.includes("*") || text.includes("*"))
  })
}
