import { describe, expect, test } from "bun:test"
import { mediaToolFiles } from "./tool-media-preview"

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
})
