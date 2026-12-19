import { afterEach, expect, setSystemTime, test } from "bun:test"
import { formatDayTime, getRelativeTime } from "./time"

const now = new Date(2026, 8, 22, 12)

const t = (key: string, params?: Record<string, string | number>) => `${key}:${params?.count ?? ""}`

afterEach(() => {
  setSystemTime()
})

test.each([
  [30_000, "common.time.justNow:"],
  [5 * 60_000, "common.time.minutesAgo.short:5"],
  [3 * 3_600_000, "common.time.hoursAgo.short:3"],
  [6 * 86_400_000, "common.time.daysAgo.short:6"],
  [7 * 86_400_000, "Sep 15"],
  [400 * 86_400_000, "Aug 18, 2025"],
])("formats %pms ago", (ago, expected) => {
  setSystemTime(now)

  expect(getRelativeTime(new Date(now.getTime() - ago).toISOString(), t, "en-US")).toBe(expected)
})

test.each([
  ["en-US", 2 * 3_600_000, "Today, 10:00 AM"],
  ["en-US", 20 * 3_600_000, "Yesterday, 4:00 PM"],
  ["ko-KR", 2 * 3_600_000, "오늘 오전 10:00"],
  ["ko-KR", 20 * 3_600_000, "어제 오후 4:00"],
  ["ko-KR", 5 * 86_400_000, "9월 17일 오후 12:00"],
  ["ko-KR", 400 * 86_400_000, "2025년 8월 18일 오후 12:00"],
])("names %s %pms ago by day and time", (locale, ago, expected) => {
  expect(formatDayTime(now.getTime() - ago, locale, now)).toBe(expected)
})
