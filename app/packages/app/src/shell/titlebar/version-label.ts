// MoruDesk: the version line at the bottom of the sidebar. A release shows its own version (MoruDesk v1.0.4); a
// source build's version is `2.0.0-local-<time>`, which says nothing to a reader and wraps the line, so it reads
// "MoruDesk (development)" instead.

/** The sidebar's version line for `version`, with `development` as the word for a source build. */
export function versionLabel(version: string, development: string) {
  return /-local\b/.test(version) ? `MoruDesk (${development})` : `MoruDesk v${version}`
}
