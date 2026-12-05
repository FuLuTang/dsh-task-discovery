// Date and time formatting for the management page. Pure: covered by node:test.

import { pluralPick } from '../i18n/plural.js'

const tagFor = localeId => (localeId === 'zh' ? 'zh-CN' : localeId || 'en')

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
