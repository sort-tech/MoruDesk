// MultiCode: one spelling for a media file's path, so the tool row's strip (tool-media-preview.tsx) and the answer's
// player (markdown.tsx) know they show the same file.

/**
 * `C:\\a\\B.png`, `C:/a/b.png` and `c:\\\\a\\\\b.png` (a path in JSON) are one key. Windows paths ignore case; other
 * paths keep it.
 */
export function mediaPathKey(path: string) {
  const slashes = path.replace(/[\\/]+/g, "/")
  return /^[A-Za-z]:\//.test(slashes) ? slashes.toLowerCase() : slashes
}

/** The answer a media element is in: the strip and the players of one turn are checked against each other. */
export function mediaTurn(element: Element): ParentNode {
  return element.closest('[data-component="session-turn"]') ?? element.ownerDocument
}
