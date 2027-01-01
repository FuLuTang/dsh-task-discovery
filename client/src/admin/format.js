// Date and time formatting for the management page. Pure: covered by node:test.

import { pluralPick } from '../i18n/plural.js'
import { localeTag, localYmd } from '../i18n/locale.js'

// Wall-clock wait, not the scheduler's budget-adjusted time or a delivery estimate.
export function pendingWait(at, now, localeId) {
  if (!Number.isFinite(at)) return ''
  const seconds = Math.max(0, Math.floor((now - at) / 1000))
  const [size, unit] = seconds < 60 ? [1, 'second'] : seconds < 3600 ? [60, 'minute'] : seconds < 86400 ? [3600, 'hour'] : [86400, 'day']
  const text = new Intl.NumberFormat(localeTag(localeId), { style: 'unit', unit, unitDisplay: 'long', maximumFractionDigits: 1, roundingMode: 'floor' }).format(seconds / size)
  return localeId === 'zh' ? text.replace(/(\d)(?=\p{Script=Han})/u, '$1 ') : text
}

// Keep units stable across browsers. Axis labels have less room than status text.
export function compactUnits(value, localeId, { axis = false } = {}) {
  const n = Math.max(0, Number(value) || 0)
  const wan = localeId === 'zh' || localeId === 'ja'
  const [scale, suffix] = wan ? [10_000, '万'] : n >= 1_000_000 ? [1_000_000, 'M'] : [1000, 'k']
  const scaled = n >= scale
  const amount = scaled ? n / scale : n
  const maximumFractionDigits = scaled && amount < (axis ? 10 : 100) ? 1 : 0
  return amount.toLocaleString(localeTag(localeId), { maximumFractionDigits, useGrouping: false }) + (scaled ? suffix : '')
}

export function zoneLabel(zone, localeId) {
  if (!zone) return ''
  if (localeId === 'zh' && zone === 'Europe/Paris') return '巴黎时间'
  if (localeId === 'zh' && zone === 'Asia/Shanghai') return '北京时间'
  const label = new Intl.DateTimeFormat(localeTag(localeId), { timeZone: zone, timeZoneName: 'longGeneric' })
    .formatToParts().find(part => part.type === 'timeZoneName').value
  const city = zone.split('/').at(-1).replaceAll('_', ' ')
  return zone.includes('/') && !label.includes(city) ? `${label} (${city})` : label
}

/** "Dec 4, 14:05" style; empty string for missing values. */
export function formatDateTime(ms, localeId) {
  if (!Number.isFinite(ms)) return ''
  try {
    return new Intl.DateTimeFormat(localeTag(localeId), {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
    }).format(new Date(ms))
  } catch {
    const date = new Date(ms)
    return `${localYmd(ms)} ${date.toTimeString().slice(0, 5)}`
  }
}

/**
 * Relative time ("5 minutes ago", "in 2 hours"); falls back to absolute beyond a week.
 * @param {number|null} ms
 * @param {number} now
 * @param {string} localeId
 */
export function formatRelative(ms, now, localeId) {
  if (!Number.isFinite(ms)) return ''
  const diff = ms - now
  const units = [
    ['second', 1000, 60],
    ['minute', 60_000, 60],
    ['hour', 3_600_000, 24],
    ['day', 86_400_000, 7],
  ]
  for (const [unit, size, limit] of units) {
    const value = Math.round(diff / size)
    if (Math.abs(value) >= limit) continue
    try {
      return new Intl.RelativeTimeFormat(localeTag(localeId), { numeric: 'auto' }).format(value, unit)
    } catch {
      break
    }
  }
  return formatDateTime(ms, localeId)
}

/** 'YYYY-MM-DD' (as the Host keys usage days) → short label like "12/4". */
export function shortDay(date) {
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(date ?? ''))
  return match ? `${Number(match[1])}/${Number(match[2])}` : String(date ?? '')
}

export { localYmd as todayInputValue }

/**
 * Localized text for a key when the dictionary has it, else the fallback (e.g. the Host's
 * English message, or the raw value of an enum a newer Host added).
 */
export function knownText(t, key, fallback) {
  const text = t(key)
  return text === key ? fallback : text
}

/**
 * Count-aware translation: `${key}.<plural category>` (one, few, many…, per Intl.PluralRules of
 * the active language) when the dictionary has it, else `key`. Gets {count} plus extra params.
 */
export function tc(t, key, count, params = {}, lang) {
  return t(pluralPick(t, key, count, key, lang), { ...params, count })
}

/** Status label key of a tombstone; a skip says whether it was "for now" or "not interested". */
export function tombLabel(ev) {
  if (ev.status === 'skipped') return ev.statusReason === 'not-interested' ? 'status.notInterested' : 'status.skippedForNow'
  return `status.${ev.status}`
}
