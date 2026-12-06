// Colour icons from the Host (CONTRACT "彩色图标与品牌图标"): brand logos (Simple Icons) and
// Twemoji. Fetched on first use, one request per icon however many components ask, cached in
// memory and localStorage under the asset version. Pure apart from the default store at the end.

import { DEFAULT_ICON } from '../icons.generated.js'
import { apiRequest } from '../api/http.js'
import { ICON_ASSETS_VERSION } from './icon-assets.generated.js'
import { isEmoji, lucideName } from './icon-name.js'

const BRAND_RE = /^brand:([a-z0-9][a-z0-9-]{0,63})$/
/** Plain names that are also brand slugs: drawn as the brand logo (the line icon is the fallback). */
const BRAND_NAMES = new Set(['github', 'gitlab', 'rss'])

/** Colour family of a line icon (no Twemoji for it, or still loading): stroke colour in dock.css. */
const CATEGORY = {
  code: 'git-pull-request git-merge git-branch git-commit-horizontal code terminal square-terminal server database package github bug wrench settings rocket',
  time: 'calendar calendar-clock alarm-clock clock history bell',
  chat: 'message-square message-circle messages-square users user bot send',
  mail: 'mail mail-open inbox newspaper rss',
  doc: 'file file-text folder book-open bookmark clipboard-list notebook-pen pencil list-checks list-todo square-check',
  warn: 'triangle-alert flag zap',
}
let categoryOf = null
/** @param {string} name - Lucide name. @returns {string|undefined} */
export function iconCategory(name) {
  categoryOf ??= new Map(Object.entries(CATEGORY).flatMap(([cat, names]) => names.split(' ').map(n => [n, cat])))
  return categoryOf.get(name)
}

/**
 * Emoji → Host key: hex code points joined by '-', without U+FE0F (Twemoji naming) and without
 * skin-tone modifiers (the Host keeps the default tone only).
 */
export function emojiKey(text) {
  return [...text].map(ch => ch.codePointAt(0).toString(16)).filter(h => h !== 'fe0f' && !/^1f3f[b-f]$/.test(h)).join('-')
}

/** The first candidate that is a line icon name, else the default (never a system emoji). */
const lineIcon = list => ({ kind: 'lucide', name: list.map(lucideName).find(Boolean) ?? DEFAULT_ICON })

/**
 * What to draw for an icon value (event icon, then channel icon): the line icon shown at once
 * (`base`), and the colour icon to fetch for it (`remote`).
 * Order: brand:<slug> (or a plain name that is a brand slug) → emoji (Twemoji) → Lucide name → default.
 * A system emoji is never drawn: a font without the glyph shows an empty box. Until the Twemoji
 * arrives, or when the Host has none, an emoji shows the next candidate's line icon or the default.
 * @param {...unknown} candidates
 * @returns {{base: {kind:'lucide', name:string}, remote: {kind:'brand'|'icon', key:string}}}
 */
export function pickIcon(...candidates) {
  const pick = (base, kind, key) => ({ base, remote: { kind, key } })
  for (let i = 0; i < candidates.length; i += 1) {
    const value = typeof candidates[i] === 'string' ? candidates[i].trim() : candidates[i]
    const rest = candidates.slice(i + 1)
    const lower = String(value).toLowerCase()
    const brand = BRAND_RE.exec(lower) ?? (BRAND_NAMES.has(lower) ? [lower, lower] : null)
    // A brand falls back to the line icon of the same name, then to the remaining candidates.
    if (brand) return pick(lineIcon([brand[1], ...rest]), 'brand', brand[1])
    if (isEmoji(value)) return pick(lineIcon(rest), 'icon', emojiKey(value))
    // The Host maps Lucide names to Twemoji where one fits (404 otherwise: the line icon stays).
    const name = lucideName(value)
    if (name) return pick({ kind: 'lucide', name }, 'icon', name)
  }
  return pick({ kind: 'lucide', name: DEFAULT_ICON }, 'icon', DEFAULT_ICON)
}

/** Near-black or near-white brand colours vanish on one theme: draw those in the text colour. */
export function brandInk(hex) {
  const n = /^[0-9a-f]{6}$/i.test(hex) ? parseInt(hex, 16) : 0
  const l = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
  return l < 0.2 || l > 0.9
}

/**
 * One request per icon however many components ask; results (including "none") cached in memory
 * and localStorage under the asset version. Offline or a Host error: the fallback stays for this
 * page and the icon is asked for again next time.
 * @param {{load:(kind:string, key:string)=>Promise<object|null>, storage?:Storage|null, version?:string}} deps
 *   load resolves to the icon, to null when the Host has none (404), and rejects on other errors.
 */
export function createIconStore({ load, storage = null, version = ICON_ASSETS_VERSION }) {
  const cache = new Map() // id → icon | null (none) | Promise (loading)
  const listeners = new Set()
  const slot = id => `td-icon:${version}:${id}`
  const read = (id) => {
    if (!cache.has(id)) {
      try {
        const raw = storage?.getItem(slot(id))
        if (raw != null) cache.set(id, raw === '0' ? null : JSON.parse(raw))
      } catch {}
    }
    return cache.get(id)
  }
  const done = (id, value, keep) => {
    cache.set(id, value)
    try { if (keep) storage?.setItem(slot(id), value ? JSON.stringify(value) : '0') } catch {}
    for (const fn of listeners) fn()
    return value
  }
  return {
    // The icon, null when there is none, undefined while unknown or loading.
    get(kind, key) {
      const v = read(`${kind}:${key}`)
      return v instanceof Promise ? undefined : v
    },
    request(kind, key) {
      const id = `${kind}:${key}`
      const v = read(id)
      if (v !== undefined) return Promise.resolve(v)
      const job = load(kind, key).then(icon => done(id, icon && typeof icon === 'object' ? icon : null, true), () => done(id, null, false))
      cache.set(id, job)
      return job
    },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
  }
}
let shared = null
/** The page-wide store (Host routes brand-icon/:slug and icon/:key). */
export function iconStore() {
  shared ??= createIconStore({
    load: (kind, key) => apiRequest('GET', `${kind === 'brand' ? 'brand-icon' : 'icon'}/${encodeURIComponent(key)}`)
      .catch((error) => { if (error?.status === 404) return null; throw error }),
    storage: typeof localStorage === 'undefined' ? null : localStorage,
  })
  return shared
}
