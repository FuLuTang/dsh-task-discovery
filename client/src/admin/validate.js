// Form parsing and validation for the management page. Pure: covered by node:test.
// Ranges are UI guards; the Host validates again and its answer wins.

/** Numeric config fields: [min, max, unit key]. */
export const NUMBER_FIELDS = Object.freeze({
  scriptIntervalMin: { min: 5, max: 1440, unit: 'unit.min' },
  quietWakeHours: { min: 1, max: 168, unit: 'unit.hour' },
  conversationWakeHours: { min: 1, max: 168, unit: 'unit.hour' },
  feedbackWakeHours: { min: 1, max: 168, unit: 'unit.hour' },
  discoveryIntervalDays: { min: 0, max: 365, unit: 'unit.day' },
  budgetDaily: { min: 1, max: 100000, unit: 'unit.call' },
  maxItems: { min: 1, max: 3, unit: 'unit.item' },
  listCap: { min: 1, max: 50, unit: 'unit.item' },
  scriptConcurrency: { min: 1, max: 16, unit: 'unit.count' },
  agentConcurrency: { min: 1, max: 8, unit: 'unit.count' },
  guardCalls: { min: 10, max: 1000, unit: 'unit.call' },
  guardMin: { min: 5, max: 240, unit: 'unit.min' },
  idleCompactMin: { min: 5, max: 1440, unit: 'unit.min' },
  compactMinTokens: { min: 0, max: 1000000, unit: 'unit.token' },
  compactMinPercent: { min: 10, max: 80, unit: 'unit.percent' },
  userActiveWindowMin: { min: 0, max: 1440, unit: 'unit.min' },
  // Channel fields
  minWakeIntervalMin: { min: 0, max: 10080, unit: 'unit.min' },
  timeoutSec: { min: 1, max: 600, unit: 'unit.sec' },
})

/**
 * Parse an integer typed by the user.
 * @param {string} key - a NUMBER_FIELDS key.
 * @param {string} raw
 * @returns {{ok:true, value:number} | {ok:false, error:'not-number'|'not-integer'|'range', min:number, max:number}}
 */
export function parseNumberField(key, raw) {
  const spec = NUMBER_FIELDS[key]
  const text = String(raw ?? '').trim().replace(/[,，\s]/g, '')
  const { min, max } = spec
  if (text === '' || !/^[+-]?\d+(\.\d+)?$/.test(text)) return { ok: false, error: 'not-number', min, max }
  const value = Number(text)
  if (!Number.isInteger(value)) return { ok: false, error: 'not-integer', min, max }
  if (value < min || value > max) return { ok: false, error: 'range', min, max }
  return { ok: true, value }
}

/** Split a textarea into trimmed, non-empty, unique entries (newline or comma separated). */
export function parseList(text) {
  const seen = new Set()
  const out = []
  for (const part of String(text ?? '').split(/[\n,，]/)) {
    const value = part.trim()
    if (value === '' || seen.has(value)) continue
    seen.add(value)
    out.push(value)
  }
  return out
}

/** Tool whitelist from text (kept for callers that only have text): empty means "no restriction" (null). */
export function parseTools(text) {
  const list = parseList(text)
  return list.length === 0 ? null : list
}

/**
 * Three meanings of a channel's tool whitelist (CONTRACT TdChannel.tools):
 *   'all'    null  - every tool in the user's environment (each call carries all their definitions)
 *   'plugin' []    - only the tools the plugin itself gives the channel agent
 *   'list'   [...] - the plugin's tools plus the listed DSH tools
 */
export function toolsMode(tools) {
  if (tools === null || tools === undefined) return 'all'
  return Array.isArray(tools) && tools.length > 0 ? 'list' : 'plugin'
}

/**
 * Whitelist value for a mode. Switching to 'list' keeps the previous names when there were any.
 * @param {'all'|'plugin'|'list'} mode
 * @param {string} text - the textarea content (used for 'list').
 * @returns {string[]|null}
 */
export function toolsFor(mode, text) {
  if (mode === 'all') return null
  if (mode === 'plugin') return []
  return parseList(text)
}

export function formatList(list) {
  return Array.isArray(list) ? list.join('\n') : ''
}

/** argv: one argument per line, kept verbatim except surrounding whitespace; blank lines dropped. */
export function parseArgv(text) {
  return String(text ?? '').split('\n').map(line => line.trim()).filter(line => line !== '')
}

export const formatArgv = argv => (Array.isArray(argv) ? argv.join('\n') : '')

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

/** @returns {string[]} names that are not valid environment variable names */
export function invalidEnvNames(list) {
  return list.filter(name => !ENV_NAME.test(name))
}

/** Absolute paths: POSIX "/...", Windows "C:\..." or UNC "\\host\...". */
export function isAbsolutePath(path) {
  return /^\//.test(path) || /^[A-Za-z]:[\\/]/.test(path) || /^\\\\[^\\]/.test(path)
}

export function invalidPaths(list) {
  return list.filter(path => !isAbsolutePath(path))
}

/** Model reference from two free-text inputs; both empty clears the model. */
export function parseModelRef(provider, model) {
  const p = String(provider ?? '').trim()
  const m = String(model ?? '').trim()
  if (p === '' && m === '') return { ok: true, value: null }
  if (p === '' || m === '') return { ok: false, error: 'required' }
  return { ok: true, value: { provider: p, model: m } }
}

/** Stable key for a {provider, model} pair in a <select>. */
export const modelKey = ref => (ref ? `${ref.provider}\u0000${ref.model}` : '')

export function sameModel(a, b) {
  if (!a || !b) return !a && !b
  return a.provider === b.provider && a.model === b.model
}

/** Convert an <input type="date"> value to local midnight in epoch ms, or null. */
export function dateInputToEpoch(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ''))
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return Number.isNaN(date.getTime()) ? null : date.getTime()
}

/** Short random id for new scripts (the Host may replace it). */
export function newScriptId(random = Math.random) {
  return 'sc_' + Math.floor(random() * 36 ** 8).toString(36).padStart(8, '0')
}
