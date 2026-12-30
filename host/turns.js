// Pure accounting for one plugin-initiated turn: usage deltas per
// `assistant/message`, the single-turn runaway guard, the one-time wrap-up
// notice when the daily cap is crossed, and the classification of how a turn
// ended. Also: tool-whitelist filtering for channel agents and the
// plugin-turn / user-turn distinction. No DSH imports, no clock.

import { checkGuard, crossedDailyLimit } from './core/budget.js'

/** Tool names that give a channel agent a shell. Denied unless `shell` is on. */
export const SHELL_TOOL_NAMES = Object.freeze(['bash', 'pwsh', 'terminal_open', 'terminal_send', 'terminal_read', 'terminal_signal', 'terminal_close', 'terminal_list'])

/**
 * Usage numbers of one assistant/message event (TokenUsage: inputTokens is
 * uncached input; cacheReadTokens is separate). Missing usage counts one call
 * with zero tokens.
 * @param {unknown} usage
 * @returns {{calls:number, inputTokens:number, outputTokens:number, cacheReadTokens:number}}
 */
export function usageDelta(usage) {
  const n = (/** @type {unknown} */ v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)
  const u = /** @type {any} */ (usage ?? {})
  return { calls: 1, inputTokens: n(u.inputTokens), outputTokens: n(u.outputTokens), cacheReadTokens: n(u.cacheReadTokens) }
}

/**
 * @typedef {object} TurnMeter
 * @property {number} startedAt
 * @property {number} calls
 * @property {number} inputTokens
 * @property {number} outputTokens
 * @property {number} cacheReadTokens
 * @property {boolean} wrapUpSent
 * @property {'calls'|'time'|null} guardTripped
 */

/** @param {number} startedAt @returns {TurnMeter} */
export function newTurnMeter(startedAt) {
  return { startedAt, calls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, wrapUpSent: false, guardTripped: null }
}

/**
 * Fold one assistant message into the meter.
 * @param {TurnMeter} meter
 * @param {object} args
 * @param {unknown} args.usage
 * @param {number} args.now
 * @param {number} args.dailyCallsBefore today's plugin calls before this message
 * @param {{budgetDaily:number, guardCalls:number, guardMin:number}} args.config
 * @returns {{meter:TurnMeter, delta:ReturnType<typeof usageDelta>, cancel:boolean, wrapUp:boolean}}
 */
export function meterAssistantMessage(meter, { usage, now, dailyCallsBefore, config }) {
  const delta = usageDelta(usage)
  const next = {
    ...meter,
    calls: meter.calls + delta.calls,
    inputTokens: meter.inputTokens + delta.inputTokens,
    outputTokens: meter.outputTokens + delta.outputTokens,
    cacheReadTokens: meter.cacheReadTokens + delta.cacheReadTokens,
  }
  const wrapUp = !meter.wrapUpSent && crossedDailyLimit(dailyCallsBefore, dailyCallsBefore + delta.calls, config.budgetDaily)
  if (wrapUp) next.wrapUpSent = true
  let cancel = false
  if (!next.guardTripped) {
    const g = checkGuard({ calls: next.calls, startedAt: meter.startedAt, now, config })
    if (g.exceeded) {
      next.guardTripped = g.reason
      cancel = true
    }
  }
  return { meter: next, delta, cancel, wrapUp }
}

/**
 * Time-based guard check between messages.
 * @param {TurnMeter} meter
 * @param {number} now
 * @param {{guardCalls:number, guardMin:number}} config
 * @returns {{meter:TurnMeter, cancel:boolean}}
 */
export function meterTick(meter, now, config) {
  if (meter.guardTripped) return { meter, cancel: false }
  const g = checkGuard({ calls: meter.calls, startedAt: meter.startedAt, now, config })
  return g.exceeded ? { meter: { ...meter, guardTripped: g.reason }, cancel: true } : { meter, cancel: false }
}

/**
 * WakeResult for a finished turn (CONTRACT section 7).
 * @param {object} args
 * @param {TurnMeter} args.meter
 * @param {unknown} args.reason turn/end reason, or null when no turn/end arrived
 * @param {number} args.now
 * @param {boolean} [args.aborted] the caller's signal fired
 * @param {string} [args.error] failure before / outside the turn
 * @returns {{ok:boolean, calls:number, inputTokens:number, outputTokens:number, cacheReadTokens:number, durationMs:number, stopped:null|'guard'|'aborted'|'error'|'busy', error?:string}}
 */
export function wakeResult({ meter, reason, now, aborted = false, error }) {
  const base = {
    calls: meter.calls,
    inputTokens: meter.inputTokens,
    outputTokens: meter.outputTokens,
    cacheReadTokens: meter.cacheReadTokens,
    durationMs: Math.max(0, now - meter.startedAt),
  }
  if (meter.guardTripped) return { ok: false, ...base, stopped: 'guard', error: `runaway guard (${meter.guardTripped})` }
  if (error !== undefined) return { ok: false, ...base, stopped: aborted ? 'aborted' : 'error', error }
  const r = /** @type {any} */ (reason)
  const kind = r?.kind
  if (kind === 'completed') return { ok: true, ...base, stopped: null }
  if (kind === 'aborted' || aborted) return { ok: false, ...base, stopped: 'aborted', error: 'turn aborted' }
  if (kind === 'error') return { ok: false, ...base, stopped: 'error', error: String(r?.error?.message ?? 'model error') }
  if (kind === 'not-admitted') return { ok: false, ...base, stopped: 'error', error: `the plugin message was not run: ${r.why ?? 'unknown reason'}` }
  return { ok: false, ...base, stopped: 'error', error: kind ? `turn ended: ${kind}` : 'turn did not end' }
}

/** Result for a target that is already running a turn. @param {number} now */
export function busyResult(now) {
  return { ok: false, calls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, durationMs: 0, stopped: /** @type {const} */ ('busy'), error: `agent is busy (${new Date(now).toISOString()})` }
}

/**
 * Tool restriction for a channel agent.
 *
 * - whitelist null: no allow-list (every inherited tool stays), shell tools
 *   denied unless `shell`.
 * - whitelist array: keep only the listed names that exist now (unknown names
 *   are dropped and reported, because tools.restrict rejects them), plus the
 *   shell tools when `shell` is on.
 * @param {{whitelist:string[]|null, shell:boolean, available:Iterable<string>, ownTools?:Iterable<string>}} args
 * @returns {{allow?:string[], deny?:string[], dropped:string[]}}
 */
export function channelToolFilter({ whitelist, shell, available, ownTools = [] }) {
  const own = new Set(ownTools)
  const have = new Set([...available].filter((n) => !own.has(n)))
  /** @type {{allow?:string[], deny?:string[], dropped:string[]}} */
  const out = { dropped: [] }
  if (Array.isArray(whitelist)) {
    const wanted = new Set(whitelist.filter((n) => !own.has(n)))
    if (shell) for (const n of SHELL_TOOL_NAMES) if (have.has(n)) wanted.add(n)
    if (!shell) for (const n of SHELL_TOOL_NAMES) wanted.delete(n)
    out.allow = [...wanted].filter((n) => have.has(n))
    out.dropped = whitelist.filter((n) => !own.has(n) && !have.has(n) && (shell || !SHELL_TOOL_NAMES.includes(n)))
  }
  if (!shell) out.deny = [...SHELL_TOOL_NAMES]
  return out
}

/**
 * Turn source of a main-agent tool call for the change log.
 * @param {{pluginTurnActive:boolean, wakeSource:'report'|'feedback'|'discovery'|'schedule'|'review'|null}} args
 * @returns {'user'|'report'|'feedback'|'discovery'|'schedule'|'review'}
 */
export function turnSourceOf({ pluginTurnActive, wakeSource }) {
  if (!pluginTurnActive) return 'user'
  return wakeSource === 'discovery' || wakeSource === 'feedback' || wakeSource === 'schedule' || wakeSource === 'review' ? wakeSource : 'report'
}

/**
 * Whether a user/message was sent by the user personally (the owner's GUI
 * prompt, or the retry button): source kind 'user' or 'retry' without a
 * `principal` (DSH records a principal only for a caller other than the
 * owner). Plugin wakes, schedule notices and other injected sources are not.
 * @param {any} data user/message data
 */
export function isOwnerMessage(data) {
  const s = data?.source
  return (s?.kind === 'user' || s?.kind === 'retry') && !s.principal
}

/**
 * Time of the last message the owner sent, in a list of events (newest last).
 * @param {readonly unknown[]} events
 * @returns {number|null}
 */
export function lastUserMessageTime(events) {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = /** @type {any} */ (events[i])
    if (e?.type === 'user/message' && isOwnerMessage(e.data) && typeof e.time === 'number') return e.time
  }
  return null
}

/**
 * Plain text of a message content array.
 * @param {unknown} content
 */
export function textOfContent(content) {
  if (!Array.isArray(content)) return ''
  return content.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('')
}
