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
