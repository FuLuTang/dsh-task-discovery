// Extra interface languages (CONTRACT §15): assets/i18n/<lang>.json, a flat key → text map with
// the same keys as the English dictionary. zh and en ship inside client.js; these are fetched by
// the browser when the interface switches to one of them. Read on first request, then kept.

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isPlainObject } from './core/util.js'

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'i18n')

/** Languages DSH offers besides zh / en (dsh-client-locale registers exactly these). */
export const EXTRA_LANGS = Object.freeze(['de', 'es', 'fr', 'ja', 'pt', 'ru'])

/** Version of a dictionary file: first 12 hex digits of the SHA-256 of its bytes. */
export function i18nVersion(text) {
  return createHash('sha256').update(text).digest('hex').slice(0, 12)
}

/**
 * @param {{dir?:string, warn?:(m:string)=>void}} [opts]
 * @returns {(lang:string) => {lang:string, version:string, dict:Record<string,string>}|null}
 */
export function createI18nAssets({ dir = DIR, warn } = {}) {
  /** @type {Map<string, {lang:string, version:string, dict:Record<string,string>}|null>} */
  const cache = new Map()
  return (lang) => {
    if (!EXTRA_LANGS.includes(lang)) return null
    if (!cache.has(lang)) {
      let entry = null
      try {
        const text = readFileSync(join(dir, `${lang}.json`), 'utf8')
        const dict = JSON.parse(text)
        if (isPlainObject(dict) && Object.values(dict).every((v) => typeof v === 'string')) entry = { lang, version: i18nVersion(text), dict }
        else warn?.(`[task-discovery] assets/i18n/${lang}.json is not a flat string map`)
      } catch (err) {
        if (/** @type {any} */ (err)?.code !== 'ENOENT') warn?.(`[task-discovery] assets/i18n/${lang}.json unreadable: ${/** @type {any} */ (err)?.message ?? err}`)
      }
      cache.set(lang, entry)
    }
    return cache.get(lang) ?? null
  }
}

/** @type {ReturnType<typeof createI18nAssets>|null} */
let shared = null
/** @param {string} lang */
export function i18nAsset(lang) {
  shared ??= createI18nAssets({ warn: (m) => console.warn(m) })
  return shared(lang)
}
