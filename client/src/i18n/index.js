// Register the plugin's dictionaries with the DSH locale service (dsh-client-locale).
// Slot entries registered with `locale: LOCALE_NS` receive a live `t` prop that follows
// language switches; code outside the render path uses `ctx.locale.bind(LOCALE_NS)`.

import { LOCALE_NS } from '../constants.js'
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
export function formatDate(ms, localeId) {
  if (!Number.isFinite(ms)) return ''
  const tag = localeId === 'zh' ? 'zh-CN' : localeId || 'en'
  try {
    return new Intl.DateTimeFormat(tag, { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(ms))
  } catch {
    return new Date(ms).toISOString().slice(0, 10)
  }
}
