// Register the plugin's dictionaries with the DSH locale service (dsh-client-locale).
// Slot entries registered with `locale: LOCALE_NS` receive a live `t` prop that follows
// language switches; code outside the render path uses `ctx.locale.bind(LOCALE_NS)`.

import { LOCALE_NS } from '../constants.js'
import { apiRequest } from '../api/http.js'
import { createRemoteLocales } from './remote.js'
import en from './en.js'
import zh from './zh.js'

/**
 * Fill the product name into every entry: entries write {app}, the name lives in 'app.name' only,
 * so renaming the product is a one-line change per language.
 * @param {Record<string,string>} dict
 */
export function withAppName(dict) {
  const name = dict['app.name']
  const out = {}
  for (const [key, value] of Object.entries(dict)) out[key] = typeof value === 'string' ? value.split('{app}').join(name) : value
  return out
}

export const DICTIONARIES = Object.freeze({ en: withAppName(en), zh: withAppName(zh) })

/**
 * @param {object} ctx - Client plugin context with the `locale` service injected.
 */
export function registerLocale(ctx) {
  ctx.effect(() => ctx.locale.register(LOCALE_NS, { zh: DICTIONARIES.zh, en: DICTIONARIES.en }), 'dsh-task-discovery: dictionaries')
  // de / es / fr / ja / pt / ru come from the Host when needed (i18n/remote.js).
  ctx.effect(() => createRemoteLocales({
    locale: ctx.locale,
    ns: LOCALE_NS,
    load: async (lang, v) => (await apiRequest('GET', `i18n/${lang}`, { query: { v } }))?.dict ?? null,
    storage: typeof localStorage === 'undefined' ? null : localStorage,
    // Entries write {app}; the translated product name is the file's own 'app.name'.
    prepare: dict => withAppName({ 'app.name': DICTIONARIES.en['app.name'], ...dict }),
  }).dispose, 'dsh-task-discovery: extra-language dictionaries')
}

/**
 * Observable source of the active locale id, for `hooks: { localeId }` in slot inject.
 * @param {object} locale - the `locale` service.
 */
export function localeIdSource(locale) {
  return {
    getSnapshot: () => locale.getSnapshot().active,
    subscribe: (listener) => locale.subscribe(listener),
  }
}

/**
 * Format an epoch-ms date for "verified as of" lines.
 * @param {number|null} ms
 * @param {string} localeId - DSH locale id ('zh', 'en', ...).
 */
/**
 * Short date for the card foot: month and day, the year only when it is not this year
 * ("12月5日", "Dec 5"; "2025年12月5日", "Dec 5, 2025").
 */
export function formatShortDate(ms, localeId, now = Date.now()) {
  if (!Number.isFinite(ms)) return ''
  const tag = localeId === 'zh' ? 'zh-CN' : localeId || 'en'
  const sameYear = new Date(ms).getFullYear() === new Date(now).getFullYear()
  try {
    return new Intl.DateTimeFormat(tag, sameYear ? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(ms))
  } catch {
    return new Date(ms).toISOString().slice(sameYear ? 5 : 0, 10)
  }
}

export function formatDate(ms, localeId) {
  if (!Number.isFinite(ms)) return ''
  const tag = localeId === 'zh' ? 'zh-CN' : localeId || 'en'
  try {
    return new Intl.DateTimeFormat(tag, { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(ms))
  } catch {
    return new Date(ms).toISOString().slice(0, 10)
  }
}
