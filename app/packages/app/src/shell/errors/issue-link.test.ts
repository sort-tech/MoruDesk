import { describe, expect, test } from "bun:test"
import { bugReportUrl, issueFormUrl, maskPrivate } from "./issue-link"

describe("maskPrivate", () => {
  test("masks keys, tokens and key-like settings", () => {
    expect(maskPrivate("key sk-abcdef1234567890 used")).toBe("key sk-*** used")
    expect(maskPrivate("Authorization: Bearer eyJhbGciOi.abc")).toBe("Authorization: Bearer ***")
    expect(maskPrivate('LITELLM_API_KEY="abc123"')).toBe('LITELLM_API_KEY="***"')
    expect(maskPrivate("apiKey: zzz")).toBe("apiKey: ***")
  })

  test("masks hosts, IP addresses and e-mail", () => {
    expect(maskPrivate("fetch http://192.168.0.3:4000/v1 failed")).toBe("fetch http://***/v1 failed")
    expect(maskPrivate("connect 10.1.2.3:4100 refused")).toBe("connect x.x.x.x refused")
    expect(maskPrivate("tunnel llm-test.example.dev is down")).toBe("tunnel *** is down")
    expect(maskPrivate("from kim@company.co.kr")).toBe("from ***@***")
  })

  test("masks user names in home folders", () => {
    expect(maskPrivate("C:\\Users\\kim\\AppData\\Roaming\\x")).toBe("C:\\Users\\<user>\\AppData\\Roaming\\x")
    expect(maskPrivate("/Users/kim/Library and /home/lee/.config")).toBe("/Users/<user>/Library and /home/<user>/.config")
  })

  test("keeps ordinary error text", () => {
    const text = "TypeError: Cannot read properties of undefined (reading 'id')\n    at render (index.js:10:5)"
    expect(maskPrivate(text)).toBe(text)
  })
})

describe("bugReportUrl", () => {
  test("fills the bug form with the masked error, version and OS", () => {
    const url = new URL(bugReportUrl({ error: "Error: bad sk-secret123456\nat x", version: "1.0.5", os: "windows" }))
    expect(url.origin + url.pathname).toBe("https://github.com/sort-tech/MoruDesk/issues/new")
    expect(url.searchParams.get("template")).toBe("bug_report.yml")
    expect(url.searchParams.get("title")).toBe("[앱 오류] Error: bad sk-***")
    expect(url.searchParams.get("error")).toBe("Error: bad sk-***\nat x")
    expect(url.searchParams.get("version")).toBe("1.0.5")
    expect(url.searchParams.get("os")).toBe("windows")
  })

  test("keeps the link short for long errors", () => {
    const url = bugReportUrl({ error: "x".repeat(20000) })
    expect(url.length).toBeLessThan(8000)
  })

  test("keeps Korean errors under GitHub's link limit", () => {
    const url = bugReportUrl({ error: "게이트웨이에 연결하지 못했습니다. ".repeat(300), version: "1.0.5", os: "Windows 11" })
    expect(url.length).toBeLessThan(8000)
    expect(new URL(url).searchParams.get("error")?.endsWith("\n…")).toBe(true)
  })

  test("masks header keys, basic auth, query keys and user names with a space", () => {
    expect(maskPrivate("X-API-Key: abc123def")).toBe("X-API-Key: ***")
    expect(maskPrivate("api-key=abc123def")).toBe("api-key=***")
    expect(maskPrivate("Authorization: Basic dXNlcjpwYXNz")).toBe("Authorization: Basic ***")
    expect(maskPrivate("GET /v1/models?key=AIzaSyA123&alt=json")).toBe("GET /v1/models?key=***&alt=json")
    expect(maskPrivate("C:\\Users\\Hong Gildong\\AppData\\x.log")).toBe("C:\\Users\\<user>\\AppData\\x.log")
    expect(maskPrivate("/Users/Hong Gildong/Desktop/a.csv")).toBe("/Users/<user>/Desktop/a.csv")
  })

  test("form links", () => {
    expect(issueFormUrl("feature_request.yml")).toBe(
      "https://github.com/sort-tech/MoruDesk/issues/new?template=feature_request.yml",
    )
  })
})
