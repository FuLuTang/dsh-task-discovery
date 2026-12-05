#!/usr/bin/env node
// Generate the colour icon assets served by the Host (CONTRACT "彩色图标与品牌图标"):
//   assets/brand-icons.json  brand logos from Simple Icons (CC0 1.0), by slug
//   assets/color-icons.json  Twemoji (CC BY 4.0) for every emoji (default skin tone), by code point key,
//                            plus the Lucide name → emoji key map
//   client/src/ui/icon-assets.generated.js  the asset version (the Client's cache key)
// Sources are dev dependencies: simple-icons, @iconify-json/twemoji (Iconify's packaging of the
// maintained Twemoji, github.com/jdecked/twemoji; SVGs optimised, artwork unchanged).
// Re-runnable: output depends only on the lists below and the installed package versions.
//
// Usage: node scripts/gen-icon-assets.mjs

import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const modules = join(root, 'node_modules')
// Read files inside the packages directly (simple-icons' exports map hides package.json).
const readJson = p => JSON.parse(readFileSync(join(modules, p), 'utf8'))

/** Brand logos offered as `brand:<slug>` (Simple Icons slugs; Douban left out: custom licence). */
export const BRAND_SLUGS = [
  'github', 'gitlab', 'gitea', 'gmail', 'protonmail', 'thunderbird', 'icloud', 'googlecalendar',
  'googledrive', 'googledocs', 'googlesheets', 'googlemeet', 'notion', 'obsidian', 'confluence',
  'jira', 'trello', 'linear', 'figma', 'discord', 'telegram', 'whatsapp', 'wechat', 'qq', 'zoom',
  'bilibili', 'youtube', 'x', 'reddit', 'zhihu', 'sinaweibo', 'xiaohongshu', 'tiktok', 'dropbox',
  'nextcloud', 'rss', 'steam', 'moodle', 'stackoverflow', 'npm', 'docker', 'githubactions', 'arxiv',
  'mastodon', 'bluesky', 'feedly',
]

/** Lucide name → emoji (names without a fitting emoji keep the line icon). */
const LUCIDE = {
  'alarm-clock': '⏰', bell: '🔔', 'book-open': '📖', bookmark: '🔖', bot: '🤖', briefcase: '💼',
  bug: '🐛', calendar: '📅', 'calendar-clock': '🗓', 'chart-bar': '📊', 'chart-line': '📈',
  'circle-help': '❓', 'clipboard-list': '📋', clock: '🕐', cloud: '☁', database: '🗄',
  download: '📥', 'external-link': '🔗', file: '📄', 'file-text': '📄', flag: '🚩', folder: '📁',
  globe: '🌐', history: '🕰', inbox: '📥', lightbulb: '💡', link: '🔗', 'list-checks': '✅',
  'list-todo': '📝', mail: '📧', 'mail-open': '📨', 'message-circle': '💬', 'message-square': '💬',
  'messages-square': '💬', newspaper: '📰', 'notebook-pen': '📝', package: '📦', pencil: '✏',
  'refresh-cw': '🔄', rocket: '🚀', search: '🔍', send: '📤', server: '🖥', settings: '⚙',
  smartphone: '📱', sparkles: '✨', 'square-check': '✅', star: '⭐', tag: '🏷', 'trending-up': '📈',
  'triangle-alert': '⚠', user: '👤', users: '👥', wrench: '🔧', zap: '⚡',
}

/** Emoji → key: lower-case hex code points joined by '-', without U+FE0F (Twemoji file naming). */
export function emojiKey(text) {
  return [...text].map(ch => ch.codePointAt(0)).filter(cp => cp !== 0xfe0f).map(cp => cp.toString(16)).join('-')
}

/** Skin-tone variants are left out (the Client drops the modifier and asks for the default tone). */
const SKIN_TONE = /(^|-)1f3f[b-f](-|$)/

function main() {
  const siVersion = readJson('simple-icons/package.json').version
  const twVersion = readJson('@iconify-json/twemoji/package.json').version
  let version = `si${siVersion}-tw${twVersion}`

  // ---- brands ----
  const siData = readJson('simple-icons/data/simple-icons.json')
  const siList = Array.isArray(siData) ? siData : siData.icons
  const siDir = join(modules, 'simple-icons')
  const brands = {}
  for (const slug of BRAND_SLUGS) {
    const meta = siList.find(i => i.slug === slug)
    if (!meta) throw new Error(`simple-icons has no "${slug}"`)
    if (meta.license && meta.license.type !== 'CC0-1.0') throw new Error(`"${slug}" is not CC0 (${meta.license.type})`)
    const svg = readFileSync(join(siDir, 'icons', `${slug}.svg`), 'utf8')
    const path = /<path d="([^"]+)"/.exec(svg)?.[1]
    if (!path) throw new Error(`no path in ${slug}.svg`)
    brands[slug] = { title: meta.title, hex: meta.hex.toUpperCase(), path }
  }

  // ---- Twemoji ----
  const tw = readJson('@iconify-json/twemoji/icons.json')
  const chars = readJson('@iconify-json/twemoji/chars.json')
  const bodyOf = (name) => {
    let n = name
    let icon = tw.icons[n]
    while (!icon && tw.aliases?.[n]) { n = tw.aliases[n].parent; icon = tw.icons[n] }
    return icon?.body ?? null
  }
  // Every Twemoji except skin-tone variants (~1900 icons): an emoji the system font lacks would
  // otherwise show as an empty box, and the Client never draws system emoji.
  const color = {}
  for (const [key, name] of Object.entries(chars)) {
    const k = key.split('-').filter(h => h !== 'fe0f').join('-')
    if (SKIN_TONE.test(k) || color[k]) continue
    const body = bodyOf(name)
    if (body) color[k] = { name, body }
  }
  const missing = Object.values(LUCIDE).filter(ch => !color[emojiKey(ch)])
  if (missing.length) throw new Error(`Twemoji has no ${missing.join(' ')}`)
  // The selection is part of the version: the Client caches "no such icon" under it.
  version += `-${createHash('sha256').update(JSON.stringify([BRAND_SLUGS, Object.keys(color).sort(), LUCIDE])).digest('hex').slice(0, 8)}`
  const lucide = Object.fromEntries(Object.entries(LUCIDE).map(([n, ch]) => [n, emojiKey(ch)]))

  mkdirSync(join(root, 'assets'), { recursive: true })
  const sorted = obj => Object.fromEntries(Object.keys(obj).sort().map(k => [k, obj[k]]))
  writeFileSync(join(root, 'assets/brand-icons.json'), `${JSON.stringify({
    version, source: `simple-icons ${siVersion}`, license: 'CC0-1.0', viewBox: '0 0 24 24', icons: sorted(brands),
  })}\n`)
  writeFileSync(join(root, 'assets/color-icons.json'), `${JSON.stringify({
    version, source: `Twemoji via @iconify-json/twemoji ${twVersion}`, license: 'CC-BY-4.0', viewBox: `0 0 ${tw.width ?? 36} ${tw.height ?? 36}`, icons: sorted(color), lucide: sorted(lucide),
  })}\n`)
  writeFileSync(join(root, 'client/src/ui/icon-assets.generated.js'), `// Generated by scripts/gen-icon-assets.mjs — do not edit.
// Asset version: part of the Client's icon cache key (CONTRACT "彩色图标与品牌图标").
export const ICON_ASSETS_VERSION = ${JSON.stringify(version)}
`)
  console.log(`brands ${Object.keys(brands).length}, emoji ${Object.keys(color).length}, lucide map ${Object.keys(lucide).length}, version ${version}`)
}

if (import.meta.url === `file://${process.argv[1]}`) main()
