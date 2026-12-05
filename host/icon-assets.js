// Colour icon data (CONTRACT §12): assets/brand-icons.json (Simple Icons) and
// assets/color-icons.json (Twemoji), read once when the plugin starts. When a
// file cannot be read the icon routes answer 404 and the tool descriptions
// list no brands; nothing else depends on them.

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isPlainObject } from './core/util.js'

const ASSETS = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets')

/** Keys of the colour-icon route: emoji code points or Lucide names. */
export const ICON_KEY_RE = /^[a-z0-9-]{1,64}$/

/**
 * @typedef {object} IconAssets
 * @property {{version:string, icons:Record<string,{title:string, hex:string, path:string}>}|null} brand
 * @property {{version:string, viewBox:string, icons:Record<string,{name?:string, body:string}>, lucide:Record<string,string>}|null} color
 */

/** @param {string} file @param {(e:unknown)=>void} [warn] */
function readJson(file, warn) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (err) {
    warn?.(err)
    return null
  }
}

/**
 * Read and check both files.
 * @param {{dir?:string, warn?:(message:string)=>void}} [opts]
 * @returns {IconAssets}
 */
export function loadIconAssets({ dir = ASSETS, warn } = {}) {
  const say = (/** @type {string} */ name) => (/** @type {unknown} */ err) => warn?.(`[task-discovery] icon data ${name} unavailable: ${/** @type {any} */ (err)?.message ?? err}`)
  const b = readJson(join(dir, 'brand-icons.json'), say('brand-icons.json'))
  const c = readJson(join(dir, 'color-icons.json'), say('color-icons.json'))
  const brand = isPlainObject(b) && typeof b.version === 'string' && isPlainObject(b.icons) ? { version: b.version, icons: b.icons } : null
  const color = isPlainObject(c) && typeof c.version === 'string' && isPlainObject(c.icons)
    ? { version: c.version, viewBox: typeof c.viewBox === 'string' ? c.viewBox : '0 0 36 36', icons: c.icons, lucide: isPlainObject(c.lucide) ? c.lucide : {} }
    : null
  return { brand, color }
}

/** @type {IconAssets|null} */
let loaded = null

/** The icon data, read on first use (the plugin calls this at start). */
export function iconAssets() {
  loaded ??= loadIconAssets({ warn: (m) => console.warn(m) })
  return loaded
}

/**
 * Brand slugs, sorted.
 * @param {IconAssets} [assets]
 */
export function brandSlugs(assets = iconAssets()) {
  return assets.brand ? Object.keys(assets.brand.icons).sort() : []
}

/**
 * One brand icon, or null.
 * @param {IconAssets} assets
 * @param {string} slug
 */
export function findBrandIcon(assets, slug) {
  if (!assets.brand || !/^[a-z0-9]{1,64}$/.test(slug) || !Object.hasOwn(assets.brand.icons, slug)) return null
  const i = assets.brand.icons[slug]
  return { version: assets.brand.version, icon: { slug, title: i.title, hex: i.hex, path: i.path } }
}

/**
 * One colour icon by emoji code point, then by Lucide name, or null.
 * @param {IconAssets} assets
 * @param {string} key
 */
export function findColorIcon(assets, key) {
  const c = assets.color
  if (!c || !ICON_KEY_RE.test(key)) return null
  const target = Object.hasOwn(c.icons, key) ? key : Object.hasOwn(c.lucide, key) ? c.lucide[key] : null
  if (!target || !Object.hasOwn(c.icons, target)) return null
  return { version: c.version, icon: { key, viewBox: c.viewBox, body: c.icons[target].body } }
}
