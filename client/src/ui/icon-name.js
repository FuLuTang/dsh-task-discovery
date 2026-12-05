// Resolve the icon values that channels and events store: a built-in Lucide name or any emoji.
// Pure: covered by node:test.

import { DEFAULT_ICON, ICONS } from '../icons.generated.js'

/** Common names a model may write that are not Lucide names. */
const ALIASES = Object.freeze({
  email: 'mail',
  git: 'git-branch',
  'pull-request': 'git-pull-request',
  pr: 'git-pull-request',
  commit: 'git-commit-horizontal',
  chat: 'message-square',
  message: 'message-square',
  messages: 'messages-square',
  doc: 'file-text',
  document: 'file-text',
  docs: 'book-open',
  web: 'globe',
  website: 'globe',
  reminder: 'alarm-clock',
  release: 'package',
  'check-square': 'square-check',
  checklist: 'list-checks',
  todo: 'list-todo',
  help: 'circle-help',
  question: 'circle-help',
  'help-circle': 'circle-help',
  'bar-chart': 'chart-bar',
  'line-chart': 'chart-line',
  phone: 'smartphone',
  'alert-triangle': 'triangle-alert',
  warning: 'triangle-alert',
  shell: 'terminal',
  cli: 'square-terminal',
})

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
  const key = name.trim().toLowerCase().replace(/^lucide[:/-]/, '').replace(/[\s_]+/g, '-')
  if (key === '') return null
  if (has(key)) return key
  const alias = ALIASES[key]
  return alias && has(alias) ? alias : null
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
 * Lucide name with the default as last resort (kept for callers that cannot draw emoji).
 * @param {unknown} name
 */
export function resolveIconName(name) {
  return lucideName(name) ?? DEFAULT_ICON
}
