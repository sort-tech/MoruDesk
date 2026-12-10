// MultiCode: the image, video and speech tools (the `media` MCP server) answer with the path they saved to. Show
// that file under the call's row, open or not, so the result is on screen without asking the model to repeat the
// path. Only the screen sees it: nothing more goes to the model.
import { getFilename } from "@opencode/util/path"
import { createEffect, createMemo, For, Match, onCleanup, Show, Switch } from "solid-js"
import { createImagePreview } from "../components/image-preview"
import { createMarkdownImages } from "../components/markdown-image"
import { useMarkdown } from "../context/markdown"
import { mediaPathKey, mediaTurn } from "./media-path"

const MEDIA_TOOL = /(?:^|_)(?:generate_(?:image|video|speech)|video_status)$/
// A Code Mode script (`execute`) that calls a media tool answers with what the media tool did.
const MEDIA_CALL = /generate_(?:image|video|speech)|video_status/

export type MediaCall = { tool: string; output?: string; input?: unknown }

// An absolute path on one line, spaces allowed ("Default Project"), up to the first media extension. It starts at a
// drive (`C:\`, not the `s:` of `https:`) or at a `/` after a space, quote or bracket (not the `/` of `1/2` or
// `이미지/영상`, nor a web address), and does not run on into the next path.
const MEDIA_PATH =
  /(?:(?<!\w)[A-Za-z]:[\\/]|(?<![^\s"'`(\[=])\/(?!\/))(?:(?![A-Za-z]:[\\/]|\s\/)[^\n"'`<>|*?])*?\.(png|jpe?g|webp|gif|mp4|webm|mov|mp3|wav|m4a|aac|ogg|oga|opus|flac)(?![\w.])/gi

export type MediaKind = "image" | "video" | "audio"

export type MediaFile = { path: string; kind: MediaKind }

export { mediaPathKey }

export function mediaKind(extension: string): MediaKind {
  if (/^(png|jpe?g|webp|gif)$/i.test(extension)) return "image"
  if (/^(mp4|webm|mov)$/i.test(extension)) return "video"
  return "audio"
}

function callsMedia(tool: string, input: unknown) {
  if (MEDIA_TOOL.test(tool)) return true
  if (tool !== "execute" || !input) return false

  return MEDIA_CALL.test(typeof input === "string" ? input : JSON.stringify(input))
}

/** The media files a media tool's answer names, in order and once each. Other tools name none. */
export function mediaToolFiles(tool: string, output: string | undefined, input?: unknown): MediaFile[] {
  if (!output || !callsMedia(tool, input)) return []
  const files = new Map<string, MediaFile>()

  for (const match of output.matchAll(MEDIA_PATH)) {
    const path = match[0]
    const key = mediaPathKey(path)
    if (!files.has(key)) files.set(key, { path, kind: mediaKind(match[1] ?? "") })
  }

  return [...files.values()]
}

/** The files a group of calls saved, once each, as one strip. */
export function toolCallsMediaFiles(calls: readonly MediaCall[]): MediaFile[] {
  const files = new Map<string, MediaFile>()

  for (const call of calls)
    for (const file of mediaToolFiles(call.tool, call.output, call.input)) files.set(mediaPathKey(file.path), file)

  return [...files.values()]
}

export function ToolMediaPreview(props: { calls: readonly MediaCall[]; onContentRendered?: () => void }) {
  // Same files, same strip: a streaming call or a re-rendered group does not reload what is already shown.
  const files = createMemo(() => toolCallsMediaFiles(props.calls), [], {
    equals: (a, b) => a.length === b.length && a.every((file, index) => file.path === b[index]?.path),
  })

  return (
    <Show when={files().length > 0}>
      <Strip files={files()} onContentRendered={props.onContentRendered} />
    </Show>
  )
}

function Strip(props: { files: MediaFile[]; onContentRendered?: () => void }) {
  const markdown = useMarkdown()
  const previewImages = createImagePreview()
  let root!: HTMLDivElement

  createEffect(() => {
    props.files
    if (!markdown?.readImage) return
    const media = createMarkdownImages(markdown.readImage)
    media.update(root)
    previewImages(root)
    // The answer may have put a player for the same file under its path first (markdown.tsx): the strip shows it.
    const keys = new Set(props.files.map((file) => mediaPathKey(file.path)))
    for (const element of mediaTurn(root).querySelectorAll<HTMLElement>("[data-markdown-media]"))
      if (keys.has(element.dataset.mediaKey ?? "")) element.remove()
    onCleanup(() => media.dispose())
  })

  const done = () => props.onContentRendered?.()

  return (
    <div ref={root} data-component="tool-media-preview">
      <For each={props.files}>
        {(file) => (
          <Switch>
            <Match when={file.kind === "image"}>
              <img
                data-slot="tool-media-image"
                data-local-image={file.path}
                data-media-key={mediaPathKey(file.path)}
                alt={getFilename(file.path)}
                title={file.path}
                onLoad={done}
                onError={done}
              />
            </Match>
            <Match when={file.kind === "video"}>
              <video
                data-slot="tool-media-video"
                data-local-image={file.path}
                data-media-key={mediaPathKey(file.path)}
                title={file.path}
                controls
                preload="metadata"
                onLoadedMetadata={done}
              />
            </Match>
            <Match when={true}>
              <audio
                data-slot="tool-media-audio"
                data-local-image={file.path}
                data-media-key={mediaPathKey(file.path)}
                title={file.path}
                controls
                preload="metadata"
                onLoadedMetadata={done}
              />
            </Match>
          </Switch>
        )}
      </For>
    </div>
  )
}
