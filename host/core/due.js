// Due-time decisions for the heartbeat (PLAN section 5). Every function maps
// stored timestamps + now to a decision; nothing here keeps a clock.

import { DAY, HOUR, MINUTE } from './util.js'
import { localDateKey } from './budget.js'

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

/** Calls today's budget must still hold for the plugin to ask for an investigation (a check takes about 12-55). */
export const INVESTIGATION_MIN_BUDGET = 60

/**
 * Investigations allowed today without the user asking. The single place
 * where the quota is decided: a later frequency rule (fewer when found leads
 * keep being skipped) plugs in here.
 * @param {{investigationsPerDay:number}} config
 * @returns {number}
 */
export function investigationQuota(config) {
  return Math.max(0, Math.floor(Number(config.investigationsPerDay) || 0))
}

/**
 * Days between investigation requests, from how the user treats discoveries:
 * every 3 discoveries skipped in a row (clicks reset the streak) add a day,
 * up to INVESTIGATION_MAX_INTERVAL_DAYS, so the plugin never stops checking.
 * @param {number} skipStreak discoverySkipStreak(events)
 */
export function investigationIntervalDays(skipStreak) {
  return Math.min(INVESTIGATION_MAX_INTERVAL_DAYS, 1 + Math.floor(Math.max(0, skipStreak) / 3))
}

/** Longest gap between investigation requests, in days. */
export const INVESTIGATION_MAX_INTERVAL_DAYS = 4

/** Whole local days from a to b. @param {number} a @param {number} b @param {import('./budget.js').TzOffset} tz */
function localDaysBetween(a, b, tz) {
  const day = (/** @type {number} */ t) => Date.parse(`${localDateKey(t, tz)}T00:00:00Z`)
  return Math.round((day(b) - day(a)) / 86_400_000)
}

/**
 * Investigations started today, from the lead pool: leads that finished one
 * today (found / nothing, by statusAt on today's local date) plus the one
 * running. A run that failed went back to open and is not counted.
 * @param {readonly {status:string, statusAt:number}[]} leads
 * @param {number} now
 * @param {import('./budget.js').TzOffset} tz
 */
export function investigationsToday(leads, now, tz) {
  const today = localDateKey(now, tz)
  return leads.filter((l) => l.status === 'checking' || ((l.status === 'found' || l.status === 'nothing') && localDateKey(l.statusAt, tz) === today)).length
}

/**
 * Whether to send the main agent today's investigation request: once per
 * local day, with open leads, quota left, enough budget, the main agent idle
 * and the user not active in it.
 * @param {{quota:number, doneToday:number, openLeads:number, lastRequestAt:number|null, remainingBudget:number, mainBusy:boolean, mainLastUserMessageAt:number|null, userActiveWindowMin:number, now:number, tz:import('./budget.js').TzOffset, intervalDays?:number}} args
 * @returns {{due:boolean, reason:'no-quota'|'requested-today'|'resting'|'no-leads'|'quota-used'|'budget'|'main-busy'|'user-active'|null}}
 */
export function investigationDecision({ quota, doneToday, openLeads, lastRequestAt, remainingBudget, mainBusy, mainLastUserMessageAt, userActiveWindowMin, now, tz, intervalDays = 1 }) {
  if (quota <= 0) return { due: false, reason: 'no-quota' }
  if (lastRequestAt !== null && localDateKey(lastRequestAt, tz) === localDateKey(now, tz)) return { due: false, reason: 'requested-today' }
  if (lastRequestAt !== null && localDaysBetween(lastRequestAt, now, tz) < intervalDays) return { due: false, reason: 'resting' }
  if (openLeads <= 0) return { due: false, reason: 'no-leads' }
  if (doneToday >= quota) return { due: false, reason: 'quota-used' }
  if (remainingBudget < INVESTIGATION_MIN_BUDGET) return { due: false, reason: 'budget' }
  if (mainBusy) return { due: false, reason: 'main-busy' }
  if (mainLastUserMessageAt !== null && now - mainLastUserMessageAt < userActiveWindowMin * MINUTE) return { due: false, reason: 'user-active' }
  return { due: true, reason: null }
}
