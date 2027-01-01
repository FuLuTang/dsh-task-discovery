// Form parsing and validation for the management page. Pure: covered by node:test.
// Ranges and field rules are the Host's (host/core/config-schema.js, host/core/channels.js);
// a value it refuses comes back as the save error.

export function parseBudget(raw) {
  const text = raw.trim().replace(',', '.')
  if (!/^\d+(?:\.\d{1,4})?$/.test(text)) return { ok: false, error: 'not-number' }
  return parseNumberField(String(Math.round(Number(text) * 10_000)))
}

/** Unit label key of each numeric field. */
export const NUMBER_UNITS = Object.freeze({
  scriptIntervalMin: 'unit.min',
  quietWakeHours: 'unit.hour',
  conversationWakeHours: 'unit.hour',
  feedbackWakeHours: 'unit.hour',
  discoveryIntervalDays: 'unit.day',
  budgetUnits: 'unit.tenThousand',
  investigationsPerDay: 'unit.times',
  maxItems: 'unit.item',
  listCap: 'unit.item',
  scriptConcurrency: 'unit.count',
  agentConcurrency: 'unit.count',
  guardCalls: 'unit.call',
  guardMin: 'unit.min',
  idleCompactMin: 'unit.min',
  compactMinTokens: 'unit.token',
  compactMinPercent: 'unit.percent',
  userActiveWindowMin: 'unit.min',
  // Channel fields
  minWakeIntervalMin: 'unit.min',
  timeoutSec: 'unit.sec',
})

/**
 * Parse an integer typed by the user (the range is checked by the Host).
 * @param {string} raw
 * @returns {{ok:true, value:number} | {ok:false, error:'not-number'|'not-integer'}}
 */
export function parseNumberField(raw) {
  const text = String(raw ?? '').trim().replace(/[,，\s]/g, '')
  if (text === '' || !/^[+-]?\d+(\.\d+)?$/.test(text)) return { ok: false, error: 'not-number' }
  const value = Number(text)
  if (!Number.isInteger(value)) return { ok: false, error: 'not-integer' }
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

/** Stable key for a {provider, model} pair in a <select>. */
export const modelPairKey = ref => (ref ? `${ref.provider}\u0000${ref.model}` : '')

// External-change detection must also notice an effort-only update.
export const modelKey = ref => ref?.reasoningEffort ? `${modelPairKey(ref)}\u0000${ref.reasoningEffort}` : modelPairKey(ref)

export function modelChoice(entry, effort, compatible) {
  if (!entry) return null
  const { provider, model, reasoningEfforts } = entry
  return compatible && effort && Array.isArray(reasoningEfforts) && reasoningEfforts.includes(effort)
    ? { provider, model, reasoningEffort: effort } : { provider, model }
}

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
