// Usage accounting per local calendar day, the daily cap and the single-turn
// runaway guard (PLAN section 9).

import { DAY, MINUTE } from './util.js'

/** Usage buckets are kept for at least this many local days. */
export const USAGE_KEEP_DAYS = 30

/** @typedef {import('./types.js').TdUsageDay} TdUsageDay */
/** @typedef {import('./types.js').TdConfig} TdConfig */

/**
 * Local time zone offset, in minutes EAST of UTC (Paris winter = +60).
 * Note: Date#getTimezoneOffset() has the opposite sign. A function form
 * receives the instant so DST transitions are handled.
 * @typedef {number | ((ms:number)=>number)} TzOffset
 */

/** @param {TzOffset} tz @param {number} ms */
const offsetAt = (tz, ms) => (typeof tz === 'function' ? tz(ms) : tz)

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
 * Next local midnight strictly after `now` (epoch ms).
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
  return localMidnight - off2
}

/** @returns {TdUsageDay} */
const emptyDay = () => ({ calls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 })

/**
 * Add usage to today's bucket. Negative / non-finite deltas are ignored.
 * @param {Record<string,TdUsageDay>} usage
 * @param {{calls?:number, inputTokens?:number, outputTokens?:number, cacheReadTokens?:number}} delta
 * @param {number} now
 * @param {TzOffset} tz
 * @returns {Record<string,TdUsageDay>}
 */
export function recordUsage(usage, delta, now, tz) {
  const key = localDateKey(now, tz)
  const cur = { ...emptyDay(), ...(usage[key] ?? {}) }
  const add = (/** @type {number|undefined} */ v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)
  return {
    ...usage,
    [key]: {
      calls: cur.calls + add(delta.calls),
      inputTokens: cur.inputTokens + add(delta.inputTokens),
      outputTokens: cur.outputTokens + add(delta.outputTokens),
      cacheReadTokens: cur.cacheReadTokens + add(delta.cacheReadTokens),
    },
  }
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
 * @returns {{date:string, calls:number, inputTokens:number, outputTokens:number, cacheReadTokens:number, limit:number, remaining:number, exhausted:boolean, resetsAt:number}}
 */
export function dailyStatus(usage, limit, now, tz) {
  const date = localDateKey(now, tz)
  const day = { ...emptyDay(), ...(usage[date] ?? {}) }
  const remaining = Math.max(0, limit - day.calls)
  return { date, ...day, limit, remaining, exhausted: remaining === 0, resetsAt: nextLocalMidnight(now, tz) }
}

/**
 * Model calls still allowed today for automatic wakes (never negative).
 * @param {Record<string,TdUsageDay>} usage
 * @param {number} limit
 * @param {number} now
 * @param {TzOffset} tz
 */
export function remainingToday(usage, limit, now, tz) {
  return dailyStatus(usage, limit, now, tz).remaining
}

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
    out.push({ date, ...emptyDay(), ...(usage[date] ?? {}) })
  }
  return {
    today: { date: today.date, calls: today.calls, inputTokens: today.inputTokens, outputTokens: today.outputTokens, cacheReadTokens: today.cacheReadTokens, limit },
    days: out,
  }
}

/**
 * Whether an automatic agent wake may start. Manual runs bypass the daily cap
 * (PLAN section 9), per-turn caps still apply.
 * @param {{usage:Record<string,TdUsageDay>, config:Pick<TdConfig,'budgetDaily'>, now:number, tz:TzOffset, manual?:boolean}} args
 * @returns {{allowed:boolean, reason:'daily-limit'|null, resetsAt:number|null}}
 */
export function canStartWake({ usage, config, now, tz, manual = false }) {
  if (manual) return { allowed: true, reason: null, resetsAt: null }
  const st = dailyStatus(usage, config.budgetDaily, now, tz)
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

/**
 * True when this usage update crossed the daily cap, i.e. the running turn
 * should be told to wrap up (it is not cancelled).
 * @param {number} callsBefore
 * @param {number} callsAfter
 * @param {number} limit
 */
export function crossedDailyLimit(callsBefore, callsAfter, limit) {
  return callsBefore < limit && callsAfter >= limit
}
