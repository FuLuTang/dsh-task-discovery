// Brand logos from the Host (CONTRACT "彩色图标与品牌图标", Simple Icons). Fetched on first use,
// one request per icon however many components ask, cached in memory and localStorage under the
// asset version. Every other icon is a Lucide line icon (icon-name.js monoIcon). Pure apart from
// the default store at the end.

import { apiRequest } from '../api/http.js'
import { ICON_ASSETS_VERSION } from './icon-assets.generated.js'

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
/** The page-wide store (Host route brand-icon/:slug; `kind` is always 'brand'). */
export function iconStore() {
  shared ??= createIconStore({
    load: (_kind, key) => apiRequest('GET', `brand-icon/${encodeURIComponent(key)}`)
      .catch((error) => { if (error?.status === 404) return null; throw error }),
    storage: typeof localStorage === 'undefined' ? null : localStorage,
  })
  return shared
}
