// Date and time formatting for the management page. Pure: covered by node:test.

import { pluralPick } from '../i18n/plural.js'

const tagFor = localeId => (localeId === 'zh' ? 'zh-CN' : localeId || 'en')

// Wall-clock wait, not the scheduler's budget-adjusted time or a delivery estimate.
export function pendingWait(at, now, localeId) {
  if (!Number.isFinite(at)) return ''
  const seconds = Math.max(0, Math.floor((now - at) / 1000))
  const [size, unit] = seconds < 60 ? [1, 'second'] : seconds < 3600 ? [60, 'minute'] : seconds < 86400 ? [3600, 'hour'] : [86400, 'day']
  const text = new Intl.NumberFormat(tagFor(localeId), { style: 'unit', unit, unitDisplay: 'long', maximumFractionDigits: 1, roundingMode: 'floor' }).format(seconds / size)
  return localeId === 'zh' ? text.replace(/(\d)(?=\p{Script=Han})/u, '$1 ') : text
}

export const compactUnits = (value, localeId) => value.toLocaleString(tagFor(localeId), { notation: 'compact', maximumSignificantDigits: 3, useGrouping: false })
export function zoneLabel(zone, localeId) {
  if (!zone) return ''
  if (localeId === 'zh' && zone === 'Europe/Paris') return '巴黎时间'
  const label = new Intl.DateTimeFormat(tagFor(localeId), { timeZone: zone, timeZoneName: 'longGeneric' })
    .formatToParts().find(part => part.type === 'timeZoneName').value
  const city = zone.split('/').at(-1).replaceAll('_', ' ')
  return zone.includes('/') && !label.includes(city) ? `${label} (${city})` : label
}

/** "Dec 4, 14:05" style; empty string for missing values. */
export function formatDateTime(ms, localeId) {
  if (!Number.isFinite(ms)) return ''
  try {
    return new Intl.DateTimeFormat(tagFor(localeId), {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
    }).format(new Date(ms))
  } catch {
    return new Date(ms).toISOString().slice(0, 16).replace('T', ' ')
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
      return new Intl.RelativeTimeFormat(tagFor(localeId), { numeric: 'auto' }).format(value, unit)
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

/** Today's date for an <input type="date"> value, in local time. */
export function todayInputValue(now = Date.now()) {
  const d = new Date(now)
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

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
