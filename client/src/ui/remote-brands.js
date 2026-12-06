// Brands the plugin does not ship (Microsoft products, Slack, LINE, WeCom…): drawn as a coloured
// tile with the first letter, and — when allowed — replaced by the logo from theSVG on jsDelivr
// (CONTRACT §16). The 46 bundled Simple Icons never come here. Pure apart from the shared flag.

import { createFlagSource } from '../dock/preview.js'

/** theSVG on jsDelivr, branch main: upstream changes show up without a plugin update. */
export const THESVG_BASE = 'https://cdn.jsdelivr.net/gh/glincker/thesvg@main/public/icons/'

/**
 * Our names → theSVG slug (null: theSVG has none, the tile stays) and the label the tile's letter
 * comes from. `dark`: variant for the dark theme when theSVG has one.
 */
export const REMOTE_BRANDS = Object.freeze({
  outlook: { slug: 'microsoft-outlook', label: 'Outlook' },
  'outlook-calendar': { slug: 'microsoft-outlook', label: 'Outlook' },
  onenote: { slug: 'microsoft-onenote', label: 'OneNote' },
  teams: { slug: 'microsoft-teams', label: 'Teams' },
  onedrive: { slug: 'microsoft-onedrive', label: 'OneDrive' },
  excel: { slug: 'microsoft-excel', label: 'Excel' },
  word: { slug: 'microsoft-word', label: 'Word' },
  powerpoint: { slug: 'microsoft-powerpoint', label: 'PowerPoint' },
  sharepoint: { slug: 'microsoft-sharepoint', label: 'SharePoint' },
  'microsoft-todo': { slug: 'microsoft-todo', label: 'To Do' },
  microsoft: { slug: 'microsoft', label: 'Microsoft' },
  skype: { slug: 'skype', label: 'Skype' },
  slack: { slug: 'slack', label: 'Slack' },
  line: { slug: 'line', label: 'LINE' },
  asana: { slug: 'asana', label: 'Asana' },
  todoist: { slug: 'todoist', label: 'Todoist' },
  evernote: { slug: 'evernote', label: 'Evernote' },
  wecom: { slug: null, label: '企业微信' },
  dingtalk: { slug: null, label: '钉钉' },
  feishu: { slug: null, label: '飞书' },
  lark: { slug: null, label: 'Lark' },
})

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/

/**
 * Where a brand name points: the theSVG file URL (null when theSVG has none / the name is not a
 * slug) and the tile's letter and colour index. Unknown names are tried as theSVG slugs.
 * @param {string} name
 * @param {{dark?:boolean}} [opts]
 */
export function remoteBrand(name, { dark = false } = {}) {
  const known = REMOTE_BRANDS[name]
  const slug = known ? known.slug : SLUG_RE.test(name) ? name : null
  const variant = known?.dark && dark ? known.dark : 'default'
  return {
    known: !!known,
    url: slug ? `${THESVG_BASE}${slug}/${variant}.svg` : null,
    letter: tileLetter(known?.label ?? name),
    tone: tileTone(name),
  }
}

/** First character: a CJK character as is, a Latin letter upper-cased. */
export function tileLetter(label) {
  const first = [...String(label).trim()][0] ?? '?'
  return first.toLocaleUpperCase('en')
}

/** Stable colour index 0–5 for a name (FNV-1a hash). */
export function tileTone(name) {
  let h = 2166136261
  for (const ch of String(name)) h = Math.imul(h ^ ch.codePointAt(0), 16777619)
  return (h >>> 0) % 6
}

const FAIL_PREFIX = 'td-thesvg-fail:'
/** A logo that failed (offline, 404) is not asked for again for a day. */
export const RETRY_AFTER_MS = 24 * 60 * 60 * 1000

/** @param {Storage|null|undefined} storage @param {string} url @param {number} [now] */
export function recentlyFailed(storage, url, now = Date.now()) {
  try {
    const at = Number(storage?.getItem(FAIL_PREFIX + url))
    return Number.isFinite(at) && at > 0 && now - at < RETRY_AFTER_MS
  } catch { return false }
}

/** @param {Storage|null|undefined} storage @param {string} url @param {number} [now] */
export function noteFailure(storage, url, now = Date.now()) {
  try { storage?.setItem(FAIL_PREFIX + url, String(now)) } catch {}
}

/** Browser-local switch (on by default): off shows only the letter tiles, no outside request. */
export const REMOTE_ICONS_KEY = 'td-remote-icons'
let flag = null
export function remoteIconsFlag() {
  flag ??= createFlagSource({ key: REMOTE_ICONS_KEY, defaultValue: true, storage: globalThis.localStorage })
  return flag
}
