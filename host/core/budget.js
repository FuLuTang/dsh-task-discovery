// Usage accounting per local calendar day, the daily cap and the single-turn
// runaway guard (PLAN section 9).

import { DAY, HOUR, MINUTE } from './util.js'

/** Usage buckets are kept for at least this many local days. */
export const USAGE_KEEP_DAYS = 30

/** @typedef {import('./types.js').TdUsageDay} TdUsageDay */
/** @typedef {import('./types.js').TdConfig} TdConfig */

/**
 * Local time zone offset, in minutes EAST of UTC (Paris winter = +60).
 * Note: Date#getTimezoneOffset() has the opposite sign. A function form
 * receives the instant so DST transitions are handled.
 * @typedef {string | number | ((ms:number)=>number)} TzOffset
 */

const zones = new Map()
/** @param {TzOffset} tz @param {number} ms */
export function offsetAt(tz, ms) {
  if (typeof tz !== 'string') return typeof tz === 'function' ? tz(ms) : tz
  if (!zones.has(tz)) zones.set(tz, new Intl.DateTimeFormat('en', { timeZone: tz, timeZoneName: 'longOffset' }))
  const label = zones.get(tz).formatToParts(ms).find(p => p.type === 'timeZoneName').value
  if (label === 'GMT') return 0
  return (label[3] === '-' ? -1 : 1) * (Number(label.slice(4, 6)) * 60 + Number(label.slice(7, 9)))
}

/** Offset of the host process's local zone, usable as a TzOffset. @param {number} ms */
export const systemTzOffset = (ms) => -new Date(ms).getTimezoneOffset()

/**
 * Local calendar date 'YYYY-MM-DD' of an instant.
 * @param {number} ms
 * @param {TzOffset} tz
 * @returns {string}
 */
export function localDateKey(ms, tz) {
  return new Date(ms + offsetAt(tz, ms) * MINUTE).toISOString().slice(0, 10)
}

/**
 * Next local midnight strictly after `now` (epoch ms). A local day can last
 * 23 or 25 hours across DST; a rolling 24-hour window is not a budget day.
 * @param {number} now
 * @param {TzOffset} tz
 * @returns {number}
 */
export function nextLocalMidnight(now, tz) {
  const off = offsetAt(tz, now) * MINUTE
  const localMidnight = Math.floor((now + off) / DAY) * DAY + DAY
  // Re-evaluate the offset at the candidate instant for DST changes.
  const guess = localMidnight - off
  const off2 = offsetAt(tz, guess) * MINUTE
  const candidate = localMidnight - off2
  const date = localDateKey(now, tz)
  if (localDateKey(candidate - 1, tz) === date && localDateKey(candidate, tz) !== date) return candidate
  // Some zones skip or repeat midnight itself.
  let lo = now, hi = now + DAY * 2
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2)
    if (localDateKey(mid, tz) === date) lo = mid
    else hi = mid
  }
  return hi
}

// Approximate median official price ratios checked 2027-01: DeepSeek Flash/Pro,
// Claude Opus/Haiku 5.5 and GPT-6.3 Astra/Luna. Not billing rates.
// DSH reports disjoint input categories: cache creation costs 1.25 in total.
export const WEIGHTS = Object.freeze({ inputTokens: 1, outputTokens: 5, cacheReadTokens: 0.05, cacheWriteTokens: 1.25 })
export const DEFAULT_BUDGET = 13_000_000
export const units = row => Math.round(Object.entries(WEIGHTS).reduce((sum, [k, w]) => sum + (row[k] ?? 0) * w, 0) * 20) / 20
const fields = ['calls', 'turns', 'compactions', 'unknown', ...Object.keys(WEIGHTS)]
function add(row, delta = {}) {
  const next = Object.fromEntries(fields.map(k => [k, (row?.[k] ?? 0) + (delta[k] ?? 0)]))
  return { ...next, used: units(next) }
}

// Keep the day's expenditure on a zone switch. Move, don't copy: switching
// back cannot multiply either the allowance or the reported expenditure.
export function changeUsageZone(state, now, from, to) {
  const before = localDateKey(now, from), after = localDateKey(now, to)
  if (state.extraCompactionDay === before) state.extraCompactionDay = after
  const current = state.usage[before]
  if (!current) return
  if (before === after && offsetAt(from, now) === offsetAt(to, now)) return
  if (before !== after) delete state.usage[before]
  const target = before === after ? undefined : state.usage[after]
  const merged = add(current, target)
  const sources = { ...target?.sources }
  for (const [name, row] of Object.entries(current.sources ?? {})) {
    sources[name] = { name, ...add(sources[name], row) }
  }
  // An old wall-clock hour cannot always be assigned to one new hour (fractional offsets).
  state.usage[after] = { ...merged, partial: true, hours: target?.hours ?? {}, sources }
}

/**
 * Add usage to today's bucket. The delta comes from usageDelta (host/turns.js),
 * which already turned the reported usage into non-negative numbers.
 * @param {Record<string,TdUsageDay>} usage
 * @param {Partial<TdUsageDay> & {source?:string}} delta
 * @param {number} now
 * @param {TzOffset} tz
 * @returns {Record<string,TdUsageDay>}
 */
export function recordUsage(usage, delta, now, tz) {
  const key = localDateKey(now, tz)
  const cur = usage[key]
  const offset = offsetAt(tz, now)
  const hour = new Date(now + offset * MINUTE).getUTCHours()
  const slot = `${hour}:${offset}`
  const source = delta.source || 'other'
  const hours = { ...cur?.hours, [slot]: { hour, offset, ...add(cur?.hours?.[slot], delta) } }
  const sources = { ...cur?.sources, [source]: { name: source, ...add(cur?.sources?.[source], delta) } }
  const timeZone = typeof tz === 'function' ? undefined : tz
  return { ...usage, [key]: { ...add(cur, delta), timeZone, hours, sources, partial: !!cur && (!cur.hours || !!cur.partial) } }
}

/**
 * Drop buckets older than keepDays local days before today (default 30).
 * @param {Record<string,TdUsageDay>} usage
 * @param {number} keepDays
 * @param {number} now
 * @param {TzOffset} tz
 * @returns {Record<string,TdUsageDay>}
 */
export function pruneUsage(usage, keepDays = USAGE_KEEP_DAYS, now, tz) {
  const oldest = localDateKey(now - keepDays * DAY, tz)
  /** @type {Record<string,TdUsageDay>} */
  const out = {}
  for (const [k, v] of Object.entries(usage)) if (k >= oldest) out[k] = v
  return out
}

/**
 * Today's totals and whether the daily cap is reached (limit 0 = no automatic calls).
 * @param {Record<string,TdUsageDay>} usage
 * @param {number} limit
 * @param {number} now
 * @param {TzOffset} tz
 */
export function dailyStatus(usage, limit, now, tz) {
  const date = localDateKey(now, tz)
  const day = add(usage[date])
  const remaining = Math.max(0, limit - day.used)
  return { date, ...day, limit, remaining, exhausted: remaining === 0, resetsAt: nextLocalMidnight(now, tz) }
}

export function dayUsage({ now, usage = {}, config = {}, tz = systemTzOffset }) {
  const zone = config.timeZone || tz
  const { used, limit, resetsAt } = dailyStatus(usage, config.budgetUnits ?? DEFAULT_BUDGET, now, zone)
  const noon = Date.parse(`${localDateKey(now, zone)}T12:00Z`)
  const start = nextLocalMidnight(noon - offsetAt(zone, now) * MINUTE - DAY, zone)
  return { used, limit, dayFraction: (now - start) / (resetsAt - start) }
}

/**
 * Weighted units still available today for automatic wakes (never negative).
 * @param {Record<string,TdUsageDay>} usage
 * @param {number} limit
 * @param {number} now
 * @param {TzOffset} tz
 */
export function remainingToday(usage, limit, now, tz) {
  return dailyStatus(usage, limit, now, tz).remaining
}

// Persist sparse buckets; only the chart needs a continuous wall-clock axis.
function reportHours(row, date, tz) {
  if (!row?.hours) return null
  const slots = { ...row.hours }
  if (!row.partial) {
    const noon = Date.parse(`${date}T12:00Z`)
    const start = nextLocalMidnight(noon - offsetAt(tz, noon) * MINUTE - DAY, tz)
    const end = nextLocalMidnight(start, tz)
    for (let at = start; at < end; at += HOUR) {
      const offset = offsetAt(tz, at)
      const hour = new Date(at + offset * MINUTE).getUTCHours()
      slots[`${hour}:${offset}`] ??= { hour, offset, ...add() }
    }
  }
  return Object.values(slots).map(reprice).sort((a, b) => (a.hour - b.hour) * 60 + b.offset - a.offset)
}

// Only reprice detailed historical rows. A legacy total alone cannot be split.
const reprice = row => Object.keys(WEIGHTS).some(k => row[k] != null) ? { ...row, used: units(row) } : row

/**
 * GET /usage payload: today plus the last USAGE_KEEP_DAYS local days, oldest
 * first, days without usage filled with zeros.
 * @param {Record<string,TdUsageDay>} usage
 * @param {number} limit
 * @param {number} now
 * @param {TzOffset} tz
 * @param {number} [days]
 */
export function usageReport(usage, limit, now, tz, days = USAGE_KEEP_DAYS) {
  const today = dailyStatus(usage, limit, now, tz)
  // Walk calendar dates back from today's local date (exact across DST).
  const todayUtc = Date.parse(`${today.date}T00:00:00Z`)
  const out = []
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(todayUtc - i * DAY).toISOString().slice(0, 10)
    const row = usage[date]
    const hours = reportHours(row, date, row?.timeZone ?? tz)
    const sources = row?.sources ? Object.values(row.sources).map(reprice).sort((a, b) => b.used - a.used) : null
    const partial = !!row && (!row.hours || !!row.partial)
    out.push({ date, ...add(row), hours, sources, partial,
      ...(!row?.hours && row && { turns: null, compactions: null, unknown: null }) })
  }
  return {
    today: { ...out.at(-1), limit, resetsAt: today.resetsAt },
    timeZone: typeof tz === 'string' ? tz : Intl.DateTimeFormat().resolvedOptions().timeZone,
    resetsAt: today.resetsAt,
    days: out,
  }
}

/**
 * Whether an automatic agent wake may start. Manual runs bypass the daily cap
 * (PLAN section 9), per-turn caps still apply.
 * @param {{usage:Record<string,TdUsageDay>, config:TdConfig, now:number, tz:TzOffset, manual?:boolean}} args
 * @returns {{allowed:boolean, reason:'daily-limit'|null, resetsAt:number|null}}
 */
export function canStartWake({ usage, config, now, tz, manual = false }) {
  // Admission only: crossing the daily limit must never interrupt a turn in flight.
  if (manual) return { allowed: true, reason: null, resetsAt: null }
  const st = dailyStatus(usage, config.budgetUnits, now, config.timeZone || tz)
  return st.exhausted ? { allowed: false, reason: 'daily-limit', resetsAt: st.resetsAt } : { allowed: true, reason: null, resetsAt: null }
}

/**
 * Single-turn runaway guard: cancel only when a plugin-initiated turn reaches
 * guardCalls model calls or guardMin minutes. The daily cap never cancels a
 * running turn.
 * @param {{calls:number, startedAt:number, now:number, config:Pick<TdConfig,'guardCalls'|'guardMin'>}} args
 * @returns {{exceeded:boolean, reason:'calls'|'time'|null}}
 */
export function checkGuard({ calls, startedAt, now, config }) {
  if (calls >= config.guardCalls) return { exceeded: true, reason: 'calls' }
  if (now - startedAt >= config.guardMin * MINUTE) return { exceeded: true, reason: 'time' }
  return { exceeded: false, reason: null }
}
