import { describe, expect, test } from "bun:test"
import { mediaToolFiles, toolCallsMediaFiles } from "./tool-media-preview"
import { mediaPathKey } from "./media-path"

describe("mediaToolFiles", () => {
  test("finds the files the media tools saved", () => {
    expect(mediaToolFiles("media_generate_image", "이미지를 저장했습니다: C:\\work\\generated\\image-1.png")).toEqual([
      { path: "C:\\work\\generated\\image-1.png", kind: "image" },
    ])
    expect(mediaToolFiles("media_video_status", "영상을 저장했습니다: /Users/me/work/generated/video-1.mp4")).toEqual([
      { path: "/Users/me/work/generated/video-1.mp4", kind: "video" },
    ])
    expect(mediaToolFiles("generate_speech", "Saved /tmp/a/speech-1.mp3 and /tmp/a/speech-1.mp3.")).toEqual([
      { path: "/tmp/a/speech-1.mp3", kind: "audio" },
    ])
  })

  test("a path with spaces", () => {
    expect(
      mediaToolFiles(
        "media_generate_image",
        "이미지를 저장했습니다: /Users/yan/Documents/Default Project/generated/image-20261209-175400.png",
      ),
    ).toEqual([{ path: "/Users/yan/Documents/Default Project/generated/image-20261209-175400.png", kind: "image" }])
    expect(mediaToolFiles("media_generate_image", "Saved: C:\\Users\\me\\My Work\\a.png")).toEqual([
      { path: "C:\\Users\\me\\My Work\\a.png", kind: "image" },
    ])
  })

  test("a Code Mode script that calls a media tool", () => {
    expect(
      mediaToolFiles("execute", "이미지를 저장했습니다: /w/generated/a-1.png", {
        code: "await tools.media_generate_image({ prompt })",
      }),
    ).toEqual([{ path: "/w/generated/a-1.png", kind: "image" }])
  })

  test("several images from one call, in order", () => {
    const output = "저장했습니다:\n/w/generated/a-1.png\n/w/generated/a-2.webp"
    expect(mediaToolFiles("media_generate_image", output).map((file) => file.path)).toEqual([
      "/w/generated/a-1.png",
      "/w/generated/a-2.webp",
    ])
  })

  test("other tools and answers without files show nothing", () => {
    expect(mediaToolFiles("read", "/w/generated/a-1.png")).toEqual([])
    expect(mediaToolFiles("execute", "/w/generated/a-1.png", { code: "await tools.read()" })).toEqual([])
    expect(mediaToolFiles("media_generate_video", "작업 ID: video_abc 상태: queued")).toEqual([])
    expect(mediaToolFiles("media_generate_image", undefined)).toEqual([])
  })

  test("a path starts at a drive or after a space, not at the / of other words or web addresses", () => {
    const paths = (output: string) =>
      mediaToolFiles("execute", output, "media_generate_image({})").map((file) => file.path)
    expect(paths("1/2 완료: C:\\work\\generated\\a.png")).toEqual(["C:\\work\\generated\\a.png"])
    expect(paths("이미지/영상 저장: C:\\work\\out\\b.mp4")).toEqual(["C:\\work\\out\\b.mp4"])
    expect(paths("see https://host/img/c.png")).toEqual([])
    expect(paths("C:\\a\\notes.txt 와 C:\\a\\d.png, /tmp/x.txt and /tmp/e.wav")).toEqual(["C:\\a\\d.png", "/tmp/e.wav"])
    expect(paths("![x](/Users/y/z.jpg)")).toEqual(["/Users/y/z.jpg"])
  })

  test("one file, however its path is spelled", () => {
    expect(mediaPathKey("C:\\Work\\A.png")).toBe(mediaPathKey("c:/work/a.png"))
    expect(mediaPathKey("C:\\\\work\\\\a.png")).toBe("c:/work/a.png")
    expect(mediaPathKey("/Users/Me/A.png")).toBe("/Users/Me/A.png")
    expect(
      toolCallsMediaFiles([
        { tool: "generate_image", output: "C:\\work\\a.png" },
        { tool: "generate_image", output: "c:/work/a.png" },
      ]),
    ).toHaveLength(1)
  })
})
