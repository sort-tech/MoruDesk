import { getDirectory, getFilename, isMachinePath } from "@opencode/util/path"
import type { OpenCodeClient } from "@opencode/client/promise"

const types = new Map([
  ["png", "image/png"],
  ["jpeg", "image/jpeg"],
  ["jpg", "image/jpeg"],
  ["gif", "image/gif"],
  ["webp", "image/webp"],
  ["svg", "image/svg+xml"],
  ["avif", "image/avif"],
  ["bmp", "image/bmp"],
  ["ico", "image/x-icon"],
  // MultiCode: generated speech and video play inline in chat replies.
  ["mp3", "audio/mpeg"],
  ["wav", "audio/wav"],
  ["m4a", "audio/mp4"],
  ["aac", "audio/aac"],
  ["ogg", "audio/ogg"],
  ["oga", "audio/ogg"],
  ["opus", "audio/ogg"],
  ["flac", "audio/flac"],
  ["mp4", "video/mp4"],
  ["webm", "video/webm"],
  ["mov", "video/quicktime"],
])

export async function readLocalImage(
  api: Pick<OpenCodeClient, "file" | "experimental">,
  directory: string,
  path: string,
  signal: AbortSignal,
): Promise<Blob | undefined> {
  const drive = /^[a-z]:[\\/]/i.test(path)
  const machine = isMachinePath(path)

  if (/^[\\/]{2}/.test(path) || (!drive && !machine && /^[a-z][a-z\d+.-]*:/i.test(path))) return
  const type = types.get(path.match(/\.([^./]+)$/)?.[1]?.toLowerCase() ?? "")

  if (!type) return
  const absolute = drive || path.startsWith("/")

  // Scope absolute images to their parent, including files outside the project.
  const bytes = machine
    ? await api.experimental.machine.file.read({ path }, { signal })
    : await api.file.read(
        {
          path: absolute ? getFilename(path) : path,
          location: { directory: absolute ? getDirectory(path) : directory },
        },
        { signal },
      )

  return new Blob([new Uint8Array(bytes)], { type })
}
