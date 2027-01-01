// Due-time decisions for the heartbeat (PLAN section 5). Every function maps
// stored timestamps + now to a decision; nothing here keeps a clock.

import { DAY, HOUR, MINUTE } from './util.js'
import { localDateKey } from './budget.js'
import { modelTime } from './slow-period.js'
import { DEFAULT_CONFIG } from './config-schema.js'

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

export const probes = ch => ch.builtin === 'conversation' || ch.scripts.length > 0

export function channelProbeAt(ch, state, pace, now) {
  const last = state.paceRates.channels[ch.id]?.scriptAt ?? (ch.builtin === 'conversation' ? state.lastScriptRoundAt : null)
  return last == null ? now : last + pace.localPace(ch).scriptIntervalMin * MINUTE
}

export function earliestProbeAt(channels, state, pace, now) {
  const times = channels.filter(ch => ch.enabled && !ch.deleted && probes(ch)).map(ch => channelProbeAt(ch, state, pace, now))
  return times.length ? Math.max(now, Math.min(...times)) : null
}

/**
 * @typedef {'pending'|'self-check'|'no-script'|'overview'} WakeReason
 */

/**
 * Whether a channel owes the main agent its picture of the source: its
 * conversation is new or will be recreated (sessionState not 'ok'), or the
 * plugin asked for a fresh picture by clearing briefedSessionId (a new main
 * conversation, a pause of RESUME_BRIEF_MS). briefedSessionId is the
 * conversation that last gave one; channels from before the field existed
 * (undefined) count as briefed while their conversation lives.
 * @param {TdChannel} ch
 * @param {string} sessionState 'ok' when the channel's conversation exists
 */
export function briefOwed(ch, sessionState) {
  if (sessionState !== 'ok') return true
  return ch.briefedSessionId !== undefined && ch.briefedSessionId !== ch.sessionId
}

/** A pause between two script rounds after which every channel reports its picture again. */
export const RESUME_BRIEF_MS = DAY

/**
 * Decide whether one channel should be woken this round.
 *
 * - its picture of the source is owed (briefOwed) -> 'overview'
 * - pending content and minWakeIntervalMin elapsed since the last wake -> 'pending'
 * - has scripts, nothing pending, quietWakeHours since the last wake -> 'self-check'
 * - no scripts, quietWakeHours since the last wake -> 'no-script'
 *
 * Never-woken channels measure quiet time from createdAt. The built-in
 * conversation channel only wakes for pending content, and its minimum wake
 * interval is the config's conversationWakeHours (the record value is ignored).
 * @param {TdChannel} ch
 * @param {{quietWakeHours:number, conversationWakeHours:number, now:number, briefOwed?:boolean}} opts
 * @returns {WakeReason|null}
 */
export function channelWakeReason(ch, { quietWakeHours, conversationWakeHours, now, briefOwed = false }) {
  if (!ch.enabled || ch.deleted) return null
  if (ch.builtin === 'machine' && !ch.pending.length) return null
  // A conversation that has not given the main agent its picture of the source yet (see briefOwed).
  if (briefOwed) return 'overview'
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
export function compactionDecision({ inMemory, idle, lastActivityAt, lastCompactedAt, contextTokens, contextWindow = null, idleCompactMin, compactMinTokens,
  // An omitted ratio follows the current configuration default.
  compactMinPercent = DEFAULT_CONFIG.compactMinPercent, now }) {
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

/**
 * Review wakes per day: the main agent looks over what it knows of the user,
 * what the channels reported and the leads, and finds out what is worth it.
 * @param {{investigationsPerDay:number}} config
 * @returns {number}
 */
export function reviewQuota(config) {
  return Math.max(0, Math.floor(Number(config.investigationsPerDay) || 0))
}

/**
 * Days between review days, from how the user treats discoveries: every 3
 * discoveries skipped in a row (clicks reset the streak) add a day, up to
 * REVIEW_MAX_INTERVAL_DAYS, so the reviews never stop.
 * @param {number} skipStreak discoverySkipStreak(events)
 */
export function reviewIntervalDays(skipStreak) {
  return Math.min(REVIEW_MAX_INTERVAL_DAYS, 1 + Math.floor(Math.max(0, skipStreak) / 3))
}

/** Longest gap between review days, in days. */
export const REVIEW_MAX_INTERVAL_DAYS = 4
/** Least time between two reviews of the same day. */
export const REVIEW_MIN_GAP_HOURS = 6

/** Whole local days from a to b. @param {number} a @param {number} b @param {import('./budget.js').TzOffset} tz */
function localDaysBetween(a, b, tz) {
  const day = (/** @type {number} */ t) => Date.parse(`${localDateKey(t, tz)}T00:00:00Z`)
  return Math.round((day(b) - day(a)) / 86_400_000)
}

/**
 * Whether to send the main agent a review wake now: quota left today (the
 * reviews of the day kept in reviewAts), the second one of a day at least
 * REVIEW_MIN_GAP_HOURS after the first, a first one of a day only once
 * intervalDays have passed since the last review day, the main agent idle and
 * the user not active in it. It does not need open leads: the review is also
 * where questions nobody raised come up. The daily budget is the caller's
 * usual wake check.
 * An opening review (a new main conversation, or a resume after a pause) is
 * not held back by the quota or the rest days; it waits until the channels'
 * reports of that round are in: no round running, no report queued.
 * @param {{quota:number, reviewAts:readonly number[], mainBusy:boolean, mainLastUserMessageAt:number|null, userActiveWindowMin:number, now:number, tz:import('./budget.js').TzOffset, intervalDays?:number, opening?:boolean, reportsComing?:boolean}} args
 * @returns {{due:boolean, reason:'no-quota'|'quota-used'|'too-soon'|'resting'|'main-busy'|'user-active'|'reports-coming'|null}}
 */
export function reviewDecision({ quota, reviewAts, mainBusy, mainLastUserMessageAt, userActiveWindowMin, now, tz, intervalDays = 1, opening = false, reportsComing = false }) {
  if (opening) {
    if (reportsComing) return { due: false, reason: 'reports-coming' }
  } else {
    if (quota <= 0) return { due: false, reason: 'no-quota' }
    const today = localDateKey(now, tz)
    const todays = reviewAts.filter((t) => localDateKey(t, tz) === today)
    if (todays.length >= quota) return { due: false, reason: 'quota-used' }
    const last = reviewAts.length ? Math.max(...reviewAts) : null
    if (todays.length && last !== null && now - last < REVIEW_MIN_GAP_HOURS * HOUR) return { due: false, reason: 'too-soon' }
    if (!todays.length && last !== null && localDaysBetween(last, now, tz) < intervalDays) return { due: false, reason: 'resting' }
  }
  if (mainBusy) return { due: false, reason: 'main-busy' }
  if (mainLastUserMessageAt !== null && now - mainLastUserMessageAt < userActiveWindowMin * MINUTE) return { due: false, reason: 'user-active' }
  return { due: true, reason: null }
}

/** Review times kept in state (enough for any quota). */
export const REVIEW_TIMES_KEEP = 4

// The virtual clock measures only automated model intervals. Real time still
// governs script runs, user activity, compression, and local-day boundaries.
export function advanceClock(previous, now, multiplier, schedule = null) {
  const elapsed = previous ? previous.elapsed + modelTime(previous.at, now, schedule) / previous.rate : now
  return { at: now, elapsed, rate: multiplier }
}

// Batch related work to wake main less often, not to reserve a gap for compression.
export function windowPlan({ state: s, cfg, pace, now, clock, tz, openingReady }) {
  const last = s.mainSlot ?? s.mainLastWakeAt ?? -Infinity
  const { mainWakeHours, discoveryEveryHours } = pace.status.effective
  const { quota, hours } = pace.review
  const waiting = quota && s.catchUp && !s.catchUp.roundDone
  const today = localDateKey(now, tz)
  const times = s.reviewAts ?? []
  const reviewsLeft = times.filter(t => localDateKey(t, tz) === today).length < quota
  const reviewIn = (s.reviewSlot ?? times.at(-1) ?? -Infinity) + hours * HOUR - clock
  const ordinary = clock - last >= mainWakeHours * HOUR
  const opening = Boolean(quota && (s.openingReviewOwed || (s.catchUp?.roundDone && ordinary)))
  const review = opening ? openingReady : !s.catchUp && reviewsLeft && reviewIn <= 0
  const first = !s.firstDiscoveryDone
  const discovery = first || (discoveryEveryHours > 0 && clock - (s.discoverySlot ?? s.lastDiscoveryAt ?? -Infinity) >= discoveryEveryHours * HOUR)
  // The cooldown gates feedback-only wakes, never delivery alongside other work.
  const feedback = s.feedbackQueue.length && clock - last >= pace.feedbackWakeHours * HOUR
  // Background reports build familiarity and supply leads for deeper reviews.
  // Deliver them with other work; they aren't a reason to wake main on their own.
  const reports = s.pendingRelays.filter(r => !r.quiet && !r.background)
  // Only a channel can judge urgency. No keyword, deadline or collection delay here.
  const urgent = reports.some(r => r.urgent)
  const collect = reports.some(r => (r.queuedSlot == null ? now - r.at : clock - r.queuedSlot) >= 30 * MINUTE)
  const manual = key => cfg.paceOverrides?.includes(key)
  // A reset restores eligibility, not a start signal. Collect the backlog for half an hour.
  const recovering = now >= s.exhaustedUntil && now - s.exhaustedUntil < 30 * MINUTE
  const planned = !waiting && !recovering && (!opening || openingReady) && (review || first || (discovery && (ordinary || manual('discoveryIntervalDays'))) ||
    (feedback && (ordinary || manual('feedbackWakeHours'))) || (ordinary && collect))
  if (!planned && !urgent) return null
  return { review: planned && review, opening, discovery: planned && discovery, urgentOnly: !planned,
    feedback: [...s.feedbackQueue],
    relays: planned ? [...s.pendingRelays] : reports.filter(r => r.urgent) }
}
