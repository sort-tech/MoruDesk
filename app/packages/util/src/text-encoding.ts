export * as TextEncoding from "./text-encoding.js"

// MoruDesk: Korean office files (CSV and text saved by Excel or Notepad) are often CP949. Read as UTF-8 they turn
// into replacement characters and the model cannot see the Korean. A file that is not UTF-8 but is valid CP949 is
// decoded as CP949 ("euc-kr" in TextDecoder is Windows-949). Line feeds never occur inside a CP949 character, so line
// paging works the same. `complete` is false when only the start of the file was read: its last character may be cut.
export function detect(bytes: Uint8Array, complete: boolean): "utf-8" | "euc-kr" {
  const valid = (encoding: "utf-8" | "euc-kr") => {
    try {
      new TextDecoder(encoding, { fatal: true }).decode(bytes, { stream: !complete })
      return true
    } catch {
      return false
    }
  }
  if (valid("utf-8")) return "utf-8"
  if (valid("euc-kr")) return "euc-kr"
  return "utf-8"
}

const utf16 = (bytes: Uint8Array): "utf-16le" | "utf-16be" | undefined => {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return "utf-16le"
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be"
  if (bytes.length % 2 !== 0 || !bytes.includes(0)) return undefined
  // Without a mark, the zero halves of its spaces and line feeds tell which half comes first.
  const zeros = [0, 0]
  bytes.forEach((byte, index) => {
    if (byte === 0) zeros[index % 2]!++
  })
  if (zeros[0] === 0) return "utf-16le"
  return zeros[1] === 0 ? "utf-16be" : undefined
}

/**
 * MoruDesk: the text of a whole file, however Notepad or PowerShell saved it: UTF-8, UTF-16 or CP949. `lossy` when some
 * bytes are none of these, so that writing the text back would lose them.
 */
export function decode(bytes: Uint8Array): { readonly text: string; readonly lossy: boolean } {
  const encoding = utf16(bytes) ?? detect(bytes, true)
  try {
    return { text: new TextDecoder(encoding, { fatal: true }).decode(bytes), lossy: false }
  } catch {
    return { text: new TextDecoder(encoding).decode(bytes), lossy: true }
  }
}
