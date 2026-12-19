type TimeKey =
  | "common.time.justNow"
  | "common.time.minutesAgo.short"
  | "common.time.hoursAgo.short"
  | "common.time.daysAgo.short"

type Translate = (key: TimeKey, params?: Record<string, string | number>) => string

export function getRelativeTime(dateString: string, t: Translate, locale: string): string {
  const date = new Date(dateString)
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffSeconds = Math.floor(diffMs / 1000)
  const diffMinutes = Math.floor(diffSeconds / 60)
  const diffHours = Math.floor(diffMinutes / 60)
  const diffDays = Math.floor(diffHours / 24)

  if (diffSeconds < 60) return t("common.time.justNow")

  if (diffMinutes < 60) return t("common.time.minutesAgo.short", { count: diffMinutes })

  if (diffHours < 24) return t("common.time.hoursAgo.short", { count: diffHours })

  if (diffDays < 7) return t("common.time.daysAgo.short", { count: diffDays })

  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  }).format(date)
}

/**
 * MoruDesk: when something happened, as a menu names it: Today and Yesterday with the time, then the date (with its year
 * when it is not this one) and the time. "오늘 오후 4:57", "Today, 4:57 PM", "12월 18일 오후 2:10".
 */
export function formatDayTime(at: number, locale: string, now = new Date()): string {
  const date = new Date(at)
  const midnight = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
  const days = Math.round((midnight(now) - midnight(date)) / 86_400_000)
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(date)

  if (days === 0 || days === 1) {
    const day = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-days, "day")
    const joined = locale.startsWith("ko") ? `${day} ${time}` : `${day}, ${time}`

    return `${joined[0]?.toLocaleUpperCase(locale)}${joined.slice(1)}`
  }

  return new Intl.DateTimeFormat(locale, {
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date)
}
