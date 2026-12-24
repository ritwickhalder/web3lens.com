/**
 * Shared, pure helpers for the public /stats23 page (same layout as
 * sessionmanager.net/stats23). No database or framework imports, so the page's
 * data loader stays small and this file is easy to test.
 *
 * Days are India Standard Time calendar days (UTC+5:30, no DST), like SSM.
 */

export const DAY_MS = 24 * 60 * 60 * 1000
export const STATS_TIME_ZONE = 'Asia/Kolkata'
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000

/** Days in the daily-signups chart (index 0 = oldest, last = today). */
export const DAILY_SERIES_DAYS = 30

/** Start of the IST calendar day containing `ms`, as a UTC timestamp. */
export function istDayStart(ms: number): number {
  return Math.floor((ms + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS
}

/**
 * Timestamp of a database date. A value without a zone (Postgres `timestamp`
 * without time zone) is read as UTC, not as the server's local time.
 */
export function parseDbTime(value: string | Date | null | undefined): number {
  if (!value) return NaN
  if (value instanceof Date) return value.getTime()
  let s = String(value).trim().replace(' ', 'T')
  if (!s.includes('T')) return new Date(s).getTime() // date only: already UTC midnight
  const zone = /(Z|[+-]\d\d(?::?\d\d)?)$/i.exec(s.slice(s.indexOf('T')))
  if (!zone) return new Date(`${s}Z`).getTime()
  // Postgres prints "+00" / "+0530"; JavaScript needs "+00:00" / "+05:30".
  const z = zone[1]
  if (/^[+-]\d\d$/.test(z)) s += ':00'
  else if (/^[+-]\d{4}$/.test(z)) s = `${s.slice(0, -2)}:${s.slice(-2)}`
  return new Date(s).getTime()
}

export type SignupWindows = {
  today: number
  yesterday: number
  dayBeforeYesterday: number
  last7: number
  prev7: number
  last30: number
  prev30: number
}

export type DailyPoint = { dayStart: number; count: number }

/**
 * Sign-up windows and the 30-day daily series from sign-up timestamps.
 * Only sign-ups from the last 60 days matter, so callers may pass just those.
 */
export function signupStats(createdAt: number[], now: number): { signups: SignupWindows; daily: DailyPoint[] } {
  const todayMs = istDayStart(now)
  const yesterdayMs = todayMs - DAY_MS
  const s: SignupWindows = { today: 0, yesterday: 0, dayBeforeYesterday: 0, last7: 0, prev7: 0, last30: 0, prev30: 0 }
  const daily = new Array<number>(DAILY_SERIES_DAYS).fill(0)

  for (const t of createdAt) {
    if (!Number.isFinite(t) || t > now + 60_000) continue
    if (t >= todayMs) s.today++
    else if (t >= yesterdayMs) s.yesterday++
    else if (t >= yesterdayMs - DAY_MS) s.dayBeforeYesterday++

    const age = now - t
    if (age <= 7 * DAY_MS) s.last7++
    else if (age <= 14 * DAY_MS) s.prev7++
    if (age <= 30 * DAY_MS) s.last30++
    else if (age <= 60 * DAY_MS) s.prev30++

    const daysAgo = t >= todayMs ? 0 : Math.ceil((todayMs - t) / DAY_MS)
    if (daysAgo < DAILY_SERIES_DAYS) daily[DAILY_SERIES_DAYS - 1 - daysAgo]++
  }

  return {
    signups: s,
    daily: daily.map((count, i) => ({ dayStart: todayMs - (DAILY_SERIES_DAYS - 1 - i) * DAY_MS, count })),
  }
}

/** How many timestamps fall within the last `days` days. */
export function countWithin(times: number[], now: number, days: number): number {
  let n = 0
  for (const t of times) if (Number.isFinite(t) && now - t <= days * DAY_MS && t <= now + 60_000) n++
  return n
}

/**
 * Everything the /stats23 view renders. `null` numbers show as "—" (a table
 * that is missing or a query that failed), never as a misleading 0.
 */
export type StatsIconName =
  | 'users'
  | 'eye'
  | 'logout'
  | 'login'
  | 'sparkles'
  | 'zap'
  | 'card'
  | 'click'
  | 'file'
  | 'download'
  | 'globe'
  | 'play'
  | 'archive'
  | 'pencil'
  | 'link'
  | 'message'

export type StatsTone = 'indigo' | 'blue' | 'sky' | 'emerald' | 'teal' | 'amber' | 'rose' | 'violet' | 'slate'

export type StatsPlanDot = 'slate' | 'cyan' | 'amber' | 'emerald' | 'pink' | 'sky'

export type StatsPageData = {
  generatedAt: number
  totalUsers: number
  paidUsers: number
  plans: { label: string; value: number; dot: StatsPlanDot }[]
  signups: SignupWindows
  daily: DailyPoint[]
  /** "Active users" card; omit when the site has no sign-in timestamps. */
  active: { subtitle: string; last7: number; last30: number } | null
  /** Second card next to "Active users" (trial, purchases, summaries…). */
  highlight: {
    title: string
    subtitle: string
    icon: StatsIconName
    value: number | null
    valueLabel: string
    rows: { label: string; value: number | string | null }[]
  } | null
  /** 7-day / 30-day table at the bottom. */
  activity: {
    title: string
    subtitle: string
    rows: { label: string; icon: StatsIconName; tone: StatsTone; d7: number | null; d30: number | null }[]
  } | null
}

/**
 * Runs `load` at most once per `ttlMs` per server instance, with a deadline and
 * a cool-down after a failure, so a public page that anyone can refresh never
 * hammers the database (and a slow database gives a page, not a timeout).
 */
export function cachedStatsLoader<T>(
  load: () => Promise<T>,
  { ttlMs = 60_000, deadlineMs = 25_000, failureCoolDownMs = 2 * 60_000 } = {}
): () => Promise<T | null> {
  let value: { at: number; data: T } | null = null
  let inFlight: Promise<T> | null = null
  let lastFailureAt = 0

  return async () => {
    const now = Date.now()
    if (value && now - value.at < ttlMs) return value.data
    if (now - lastFailureAt < failureCoolDownMs) return value?.data ?? null

    if (!inFlight) {
      inFlight = load()
        .then((data) => {
          value = { at: Date.now(), data }
          return data
        })
        .finally(() => {
          inFlight = null
        })
    }

    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('stats timed out')), deadlineMs)
    })
    try {
      return await Promise.race([inFlight, deadline])
    } catch (e) {
      lastFailureAt = Date.now()
      console.error('[stats23] Failed to load stats:', e instanceof Error ? e.message : e)
      // A stale page beats an error page.
      return value?.data ?? null
    } finally {
      clearTimeout(timer)
    }
  }
}
