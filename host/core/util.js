// Small dependency-free helpers shared by the pure core and the host side.

import { randomBytes } from 'node:crypto'

const ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

/**
 * Random lowercase alphanumeric string.
 * @param {number} [length]
 * @param {(n:number)=>Uint8Array} [bytes] injectable entropy source for tests
 * @returns {string}
 */
export function randomString(length = 12, bytes = (n) => randomBytes(n)) {
  const raw = bytes(length)
  let out = ''
  for (let i = 0; i < length; i++) out += ID_ALPHABET[raw[i] % ID_ALPHABET.length]
  return out
}

/**
 * Prefixed id such as 'ev_k3j2...'.
 * @param {string} prefix e.g. 'ev', 'ch', 'sc'
 * @param {(n:number)=>Uint8Array} [bytes]
 * @returns {string}
 */
export function makeId(prefix, bytes) {
  return `${prefix}_${randomString(12, bytes)}`
}

/**
 * Deep copy of plain JSON-like data.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function deepClone(value) {
  return value === undefined ? value : structuredClone(value)
}

/**
 * Recursively freeze plain data in place and return it.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const key of Object.keys(value)) deepFreeze(/** @type {any} */ (value)[key])
  }
  return value
}

/** @param {unknown} v @returns {v is Record<string, unknown>} */
export function isPlainObject(v) {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false
  const proto = Object.getPrototypeOf(v)
  return proto === Object.prototype || proto === null
}

/** @param {unknown} v @returns {v is number} */
export function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v)
}

/** @param {unknown} v @returns {v is string} */
export function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0
}

/**
 * Stable JSON serialization (sorted keys) used for change detection.
 * @param {unknown} value
 * @returns {string}
 */
export function stableStringify(value) {
  return JSON.stringify(value, (_key, v) => {
    if (isPlainObject(v)) {
      /** @type {Record<string, unknown>} */
      const out = {}
      for (const k of Object.keys(v).sort()) out[k] = v[k]
      return out
    }
    return v
  })
}

/**
 * Truncate a string so that its UTF-8 encoding fits in maxBytes, without
 * splitting a code point.
 * @param {string} text
 * @param {number} maxBytes
 * @returns {{text:string, truncated:boolean}}
 */
export function truncateUtf8(text, maxBytes) {
  const buf = Buffer.from(text, 'utf8')
  if (buf.length <= maxBytes) return { text, truncated: false }
  let end = maxBytes
  // Step back over UTF-8 continuation bytes (10xxxxxx).
  while (end > 0 && (buf[end] & 0xc0) === 0x80) end--
  return { text: buf.subarray(0, end).toString('utf8'), truncated: true }
}

/**
 * True for absolute http(s) URLs only.
 * @param {unknown} v
 * @returns {v is string}
 */
export function isHttpUrl(v) {
  if (typeof v !== 'string' || v.length > 2000) return false
  try {
    const u = new URL(v)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR
