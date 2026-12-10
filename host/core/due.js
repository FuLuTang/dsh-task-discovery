// Due-time decisions for the heartbeat (PLAN section 5). Every function maps
// stored timestamps + now to a decision; nothing here keeps a clock.

import { DAY, HOUR, MINUTE } from './util.js'

/** @typedef {import('./types.js').TdChannel} TdChannel */

/** Consecutive failures after which a channel is called out in the report. */
export const FAIL_STREAK_ALERT = 3

/**
 * @param {{lastScriptRoundAt:number|null, scriptIntervalMin:number, now:number}} args
 * @returns {boolean}
 */
export function isScriptRoundDue({ lastScriptRoundAt, scriptIntervalMin, now }) {
  if (lastScriptRoundAt === null) return true
  return now - lastScriptRoundAt >= scriptIntervalMin * MINUTE
}

/**
 * Next scheduled round, or null when automation is off.
 * @param {{lastScriptRoundAt:number|null, scriptIntervalMin:number, now:number, operational:boolean}} args
 * @returns {number|null}
 */
export function nextScriptRoundAt({ lastScriptRoundAt, scriptIntervalMin, now, operational }) {
  if (!operational) return null
  if (lastScriptRoundAt === null) return now
  return Math.max(now, lastScriptRoundAt + scriptIntervalMin * MINUTE)
}

/**
 * @typedef {'pending'|'self-check'|'no-script'} WakeReason
 */

/**
 * Decide whether one channel should be woken this round.
 *
 * - pending content and minWakeIntervalMin elapsed since the last wake -> 'pending'
 * - has scripts, nothing pending, quietWakeHours since the last wake -> 'self-check'
 * - no scripts, quietWakeHours since the last wake -> 'no-script'
 *
 * Never-woken channels measure quiet time from createdAt. The built-in
 * conversation channel only wakes for pending content, and its minimum wake
 * interval is the config's conversationWakeHours (the record value is ignored).
 * @param {TdChannel} ch
 * @param {{quietWakeHours:number, conversationWakeHours:number, now:number}} opts
 * @returns {WakeReason|null}
 */
export function channelWakeReason(ch, { quietWakeHours, conversationWakeHours, now }) {
  if (!ch.enabled || ch.deleted) return null
  const sinceWake = ch.lastWakeAt === null ? Infinity : now - ch.lastWakeAt
  const minWakeMs = ch.builtin === 'conversation' ? conversationWakeHours * HOUR : ch.minWakeIntervalMin * MINUTE
  if (ch.pending.length > 0) {
    return sinceWake >= minWakeMs ? 'pending' : null
  }
  if (ch.builtin === 'conversation') return null
  // A channel without scripts has nothing that would wake it: its first check runs at the first round.
  if (ch.scripts.length === 0 && ch.lastWakeAt === null) return 'no-script'
  if (now - (ch.lastWakeAt ?? ch.createdAt) < quietWakeHours * HOUR) return null
  return ch.scripts.length > 0 ? 'self-check' : 'no-script'
}

/**
 * Whether to wake the main agent to deliver feedback (PLAN section 5):
 * feedback is queued and the main agent has not been woken for
 * feedbackWakeHours, the main agent is idle and no user message arrived in the
 * main conversation within userActiveWindowMin.
 * @param {{feedbackCount:number, mainLastWakeAt:number|null, feedbackWakeHours:number, mainBusy:boolean, mainLastUserMessageAt:number|null, userActiveWindowMin:number, now:number, wakeAllowed?:boolean}} args
 * @returns {{deliver:boolean, reason:'empty'|'feedback-waiting'|'main-busy'|'user-active'|'budget'|null}}
 */
export function deliveryDecision({ feedbackCount, mainLastWakeAt, feedbackWakeHours, mainBusy, mainLastUserMessageAt, userActiveWindowMin, now, wakeAllowed = true }) {
  if (feedbackCount === 0) return { deliver: false, reason: 'empty' }
  if (mainLastWakeAt !== null && now - mainLastWakeAt < feedbackWakeHours * HOUR) return { deliver: false, reason: 'feedback-waiting' }
  if (mainBusy) return { deliver: false, reason: 'main-busy' }
  if (mainLastUserMessageAt !== null && now - mainLastUserMessageAt < userActiveWindowMin * MINUTE) return { deliver: false, reason: 'user-active' }
  if (!wakeAllowed) return { deliver: false, reason: 'budget' }
  return { deliver: true, reason: null }
}

/**
 * Channel discovery: first run as soon as the plugin is operational, then
 * every discoveryIntervalDays (0 disables the periodic runs, not the first one).
 * @param {{firstDiscoveryDone:boolean, lastDiscoveryAt:number|null, discoveryIntervalDays:number, now:number}} args
 * @returns {{due:boolean, reason:'first'|'periodic'|null}}
 */
export function discoveryDecision({ firstDiscoveryDone, lastDiscoveryAt, discoveryIntervalDays, now }) {
  if (!firstDiscoveryDone) return { due: true, reason: 'first' }
  if (discoveryIntervalDays <= 0) return { due: false, reason: null }
  if (lastDiscoveryAt === null || now - lastDiscoveryAt >= discoveryIntervalDays * DAY) return { due: true, reason: 'periodic' }
  return { due: false, reason: null }
}

/**
 * Whether to compact a conversation (plugin-started: idle compaction and the
 * check before a wake). All must hold: live, idle, activity since the last
 * compaction, quiet for idleCompactMin, at least compactMinTokens, and — when
 * the model's context window is known — at least compactMinPercent of it.
 * With the window unknown only the other conditions count (windowUnknown).
 * @param {{inMemory:boolean, idle:boolean, lastActivityAt:number|null, lastCompactedAt:number|null, contextTokens:number|null, contextWindow?:number|null, idleCompactMin:number, compactMinTokens:number, compactMinPercent?:number, now:number}} args
 * @returns {{due:boolean, reason:'not-live'|'busy'|'no-activity'|'recently-active'|'nothing-new'|'too-small'|'below-ratio'|null, windowUnknown?:boolean}}
 */
export function compactionDecision({ inMemory, idle, lastActivityAt, lastCompactedAt, contextTokens, contextWindow = null, idleCompactMin, compactMinTokens, compactMinPercent = 40, now }) {
  if (!inMemory) return { due: false, reason: 'not-live' }
  if (!idle) return { due: false, reason: 'busy' }
  if (lastActivityAt === null) return { due: false, reason: 'no-activity' }
  if (now - lastActivityAt < idleCompactMin * MINUTE) return { due: false, reason: 'recently-active' }
  if (lastCompactedAt !== null && lastActivityAt <= lastCompactedAt) return { due: false, reason: 'nothing-new' }
  if (contextTokens === null || contextTokens < compactMinTokens) return { due: false, reason: 'too-small' }
  if (typeof contextWindow !== 'number' || !(contextWindow > 0)) return { due: true, reason: null, windowUnknown: true }
  if (contextTokens * 100 < compactMinPercent * contextWindow) return { due: false, reason: 'below-ratio' }
  return { due: true, reason: null }
}
