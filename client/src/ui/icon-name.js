// Resolve the icon values that channels and events store: a built-in Lucide name or any emoji.
// The tools list the built-in names for the model (host/tools-main.js iconHelp); an unknown name
// is not guessed at, it falls back to the next candidate (the channel icon) or the default.
// Pure: covered by node:test.

import { DEFAULT_ICON, ICONS } from '../icons.generated.js'

const has = key => Object.prototype.hasOwnProperty.call(ICONS, key)

/**
 * Whether a value is a single emoji (one grapheme, possibly with ZWJ sequences, skin tones,
 * variation selectors, keycaps or flags). Plain letters and digits are not emoji.
 * @param {unknown} value
 */
export function isEmoji(value) {
  if (typeof value !== 'string') return false
  const text = value.trim()
  if (text === '' || text.length > 32) return false
  // Regional-indicator pairs (flags) and keycaps like 1️⃣.
  if (/^(\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3)$/u.test(text)) return true
  if (!/\p{Extended_Pictographic}/u.test(text)) return false
  // Every code point must belong to emoji grammar: pictographs, modifiers, ZWJ, VS16, tags.
  return /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u200D|\uFE0F|\uFE0E|[\u{E0020}-\u{E007F}])+$/u.test(text)
    && segmentCount(text) === 1
}

function segmentCount(text) {
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    let n = 0
    for (const _ of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)) n += 1
    return n
  }
  return 1
}

/**
 * Lucide name for a value, or null when it is not one we can draw.
 * @param {unknown} name
 * @returns {string|null}
 */
export function lucideName(name) {
  if (typeof name !== 'string') return null
  const key = name.trim().toLowerCase()
  return key !== '' && has(key) ? key : null
}

/**
 * Resolve an icon value with fallbacks (event icon → channel icon → default).
 * @param {...unknown} candidates - tried in order.
 * @returns {{kind:'lucide', name:string} | {kind:'emoji', text:string}}
 */
export function resolveIcon(...candidates) {
  for (const value of candidates) {
    if (isEmoji(value)) return { kind: 'emoji', text: value.trim() }
    const name = lucideName(value)
    if (name) return { kind: 'lucide', name }
  }
  return { kind: 'lucide', name: DEFAULT_ICON }
}

/**
 * Emoji an agent commonly picks → the line icon drawn for it (the UI no longer draws colour or
 * system emoji: every default icon is one monochrome line style). Keys are the emoji without
 * U+FE0F. An emoji not listed falls through to the next candidate (channel icon) or the default.
 */
const EMOJI_LINE = {
  mail: '📧 ✉ 📨 📩 📬 📭 📮 📪 📫',
  inbox: '📥',
  send: '📤',
  'message-square': '💬 🗨 🗯',
  bell: '🔔 📢 📣',
  github: '🐙 🐱',
  'git-pull-request': '🔀',
  'git-branch': '🌿',
  code: '💻 🧑‍💻 👨‍💻 👩‍💻',
  terminal: '⌨ 🖥',
  bug: '🐛 🐞 🪲',
  package: '📦',
  tag: '🏷 🔖',
  rocket: '🚀',
  wrench: '🔧 🛠 🔨 ⚙',
  bot: '🤖',
  calendar: '📅 📆 🗓',
  'alarm-clock': '⏰',
  clock: '🕐 🕑 🕒 🕓 🕔 🕕 🕖 🕗 🕘 🕙 🕚 🕛 ⌚ ⏱ ⏲ ⌛ ⏳',
  folder: '📁 📂 🗂',
  'file-text': '📄 📃 📑 📋 🧾',
  'book-open': '📖 📚 📕 📗 📘 📙 📓 📔 🎓 🏫',
  'notebook-pen': '📝 ✍ 🖊 🖋 ✏',
  newspaper: '📰 🗞',
  bookmark: '📌 📍',
  globe: '🌐 🌍 🌎 🌏',
  link: '🔗',
  search: '🔍 🔎',
  cloud: '☁',
  database: '🗄 💾 💿',
  download: '⬇',
  'refresh-cw': '🔄 🔁',
  smartphone: '📱 📲',
  'square-check': '✅ ☑ ✔',
  star: '⭐ 🌟',
  flag: '🚩 🏁',
  'circle-help': '❓ ❔',
  lightbulb: '💡',
  sparkles: '✨ 🎉 🎊',
  'triangle-alert': '⚠ ❗ ❕ 🚨 ‼',
  zap: '⚡ 🔥',
  'chart-line': '📈',
  'chart-bar': '📊',
  users: '👥 👪',
  user: '👤 🙋 🧑',
  briefcase: '💼',
}
let emojiLine = null
/** Line icon name for an emoji, or null. @param {string} text */
export function lineForEmoji(text) {
  emojiLine ??= new Map(Object.entries(EMOJI_LINE).flatMap(([name, list]) => list.split(' ').map(e => [e.replace(/\uFE0F/g, ''), name])))
  const key = String(text).trim().replace(/\uFE0F/g, '').replace(/[\u{1F3FB}-\u{1F3FF}]/gu, '')
  const name = emojiLine.get(key)
  return name && has(name) ? name : null
}

/**
 * What the UI draws for an icon value (event icon, then channel icon): a brand logo
 * (brand:<slug>, or a plain name that is a brand slug) kept in a same-size tile, otherwise one
 * monochrome line icon — a Lucide name, an emoji mapped to its line icon, or the default.
 * An emoji without a mapping falls through to the next candidate.
 * @param {...unknown} candidates
 * @returns {{kind:'brand', key:string, line:string} | {kind:'lucide', name:string}}
 */
export function monoIcon(...candidates) {
  for (let i = 0; i < candidates.length; i += 1) {
    const value = typeof candidates[i] === 'string' ? candidates[i].trim() : candidates[i]
    if (typeof value !== 'string' || value === '') continue
    const lower = value.toLowerCase()
    const brand = /^brand:([a-z0-9][a-z0-9-]{0,63})$/.exec(lower)?.[1] ?? (BRAND_SLUGS.has(lower) ? lower : null)
    if (brand) {
      const rest = candidates.slice(i + 1).map(c => (isEmoji(c) ? lineForEmoji(c) : lucideName(c))).find(Boolean)
      return { kind: 'brand', key: brand, line: lucideName(brand) ?? rest ?? DEFAULT_ICON }
    }
    if (isEmoji(value)) {
      const name = lineForEmoji(value)
      if (name) return { kind: 'lucide', name }
      continue
    }
    const name = lucideName(value)
    if (name) return { kind: 'lucide', name }
  }
  return { kind: 'lucide', name: DEFAULT_ICON }
}
/** Plain names that are also brand slugs (same set as icon-store.js BRAND_NAMES). */
const BRAND_SLUGS = new Set(['github', 'gitlab', 'rss'])
