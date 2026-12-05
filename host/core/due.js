// Due-time decisions for the heartbeat (PLAN section 5). Every function maps
// stored timestamps + now to a decision; nothing here keeps a clock.

import { DAY, HOUR, MINUTE } from './util.js'

/** @typedef {import('./types.js').TdChannel} TdChannel */
/** @typedef {import('./types.js').TdConfig} TdConfig */

/** Consecutive failures after which a channel is called out in the report. */
export const FAIL_STREAK_ALERT = 3

/**
 * @param {{lastScriptRoundAt:number|null, scriptIntervalMin:number, now:number}} args
 * @returns {boolean}
 */
export function isScriptRoundDue({ lastScriptRoundAt, scriptIntervalMin, now }) {
  if (lastScriptRoundAt === null) return true
  // Clock moved backwards: a timestamp in the future must not stall the schedule.
  if (lastScriptRoundAt > now) return true
  return now - lastScriptRoundAt >= scriptIntervalMin * MINUTE
}

/**
 * Next scheduled round, or null when automation is off.
 * @param {{lastScriptRoundAt:number|null, scriptIntervalMin:number, now:number, operational:boolean}} args
 * @returns {number|null}
 */
export function nextScriptRoundAt({ lastScriptRoundAt, scriptIntervalMin, now, operational }) {
  if (!operational) return null
  if (lastScriptRoundAt === null || lastScriptRoundAt > now) return now
  return Math.max(now, lastScriptRoundAt + scriptIntervalMin * MINUTE)
}

/**
 * True when the channel's wake is driven by a probe rather than a periodic
 * check: it has scripts, or it is the built-in conversation channel whose
 * probe is internal.
 * @param {TdChannel} ch
 */
export const hasProbe = (ch) => ch.scripts.length > 0 || ch.builtin === 'conversation'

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
  // A last wake in the future (clock moved back) counts as long ago.
  const sinceWake = ch.lastWakeAt === null || ch.lastWakeAt > now ? Infinity : now - ch.lastWakeAt
  const minWakeMs = ch.builtin === 'conversation' ? conversationWakeHours * HOUR : ch.minWakeIntervalMin * MINUTE
  if (ch.pending.length > 0) {
    return sinceWake >= minWakeMs ? 'pending' : null
  }
  if (ch.builtin === 'conversation') return null
  // A channel without scripts has nothing that would wake it: its first check runs at the first round.
  if (ch.scripts.length === 0 && ch.lastWakeAt === null) return 'no-script'
  const since = ch.lastWakeAt ?? ch.createdAt
  const quietFor = since > now ? Infinity : now - since
  if (quietFor < quietWakeHours * HOUR) return null
  return ch.scripts.length > 0 ? 'self-check' : 'no-script'
}

/**
 * Channels to wake this round, pending first, then oldest wake first.
 * @param {{channels:TdChannel[], config:Pick<TdConfig,'quietWakeHours'|'conversationWakeHours'>, now:number, wakeAllowed?:boolean}} args
 * @returns {{channelId:string, reason:WakeReason}[]}
 */
export function selectChannelsToWake({ channels, config, now, wakeAllowed = true }) {
  if (!wakeAllowed) return []
  /** @type {{channelId:string, reason:WakeReason, last:number}[]} */
  const out = []
  for (const ch of channels) {
    const reason = channelWakeReason(ch, { quietWakeHours: config.quietWakeHours, conversationWakeHours: config.conversationWakeHours, now })
    if (reason) out.push({ channelId: ch.id, reason, last: ch.lastWakeAt ?? -Infinity })
  }
  const order = { pending: 0, 'self-check': 1, 'no-script': 2 }
  out.sort((a, b) => order[a.reason] - order[b.reason] || a.last - b.last)
  return out.map(({ channelId, reason }) => ({ channelId, reason }))
}

/**
 * Whether to wake the main agent for delivery (PLAN section 5): reports are
 * queued, or feedback is queued and the main agent has not been woken for
 * feedbackWakeHours. Both require an idle main agent and no user message in
 * the main conversation within userActiveWindowMin.
 * @param {{reportCount:number, feedbackCount:number, mainLastWakeAt:number|null, feedbackWakeHours:number, mainBusy:boolean, mainLastUserMessageAt:number|null, userActiveWindowMin:number, now:number, wakeAllowed?:boolean}} args
 * @returns {{deliver:boolean, trigger:'reports'|'feedback'|null, reason:'empty'|'feedback-waiting'|'main-busy'|'user-active'|'budget'|null}}
 */
export function deliveryDecision({ reportCount, feedbackCount, mainLastWakeAt, feedbackWakeHours, mainBusy, mainLastUserMessageAt, userActiveWindowMin, now, wakeAllowed = true }) {
  /** @type {'reports'|'feedback'|null} */
  let trigger = null
  if (reportCount > 0) trigger = 'reports'
  else if (feedbackCount > 0) {
    if (mainLastWakeAt !== null && mainLastWakeAt <= now && now - mainLastWakeAt < feedbackWakeHours * HOUR) return { deliver: false, trigger: null, reason: 'feedback-waiting' }
    trigger = 'feedback'
  }
  if (!trigger) return { deliver: false, trigger: null, reason: 'empty' }
  if (mainBusy) return { deliver: false, trigger, reason: 'main-busy' }
  if (mainLastUserMessageAt !== null && mainLastUserMessageAt <= now && now - mainLastUserMessageAt < userActiveWindowMin * MINUTE) {
    return { deliver: false, trigger, reason: 'user-active' }
  }
  if (!wakeAllowed) return { deliver: false, trigger, reason: 'budget' }
  return { deliver: true, trigger, reason: null }
}

/**
 * Channel discovery: first run as soon as the config is complete, then every
 * discoveryIntervalDays (0 disables the periodic runs, not the first one).
 * @param {{operational:boolean, firstDiscoveryDone:boolean, lastDiscoveryAt:number|null, discoveryIntervalDays:number, now:number}} args
 * @returns {{due:boolean, reason:'first'|'periodic'|null}}
 */
export function discoveryDecision({ operational, firstDiscoveryDone, lastDiscoveryAt, discoveryIntervalDays, now }) {
  if (!operational) return { due: false, reason: null }
  if (!firstDiscoveryDone) return { due: true, reason: 'first' }
  if (discoveryIntervalDays <= 0) return { due: false, reason: null }
  if (lastDiscoveryAt === null || lastDiscoveryAt > now || now - lastDiscoveryAt >= discoveryIntervalDays * DAY) return { due: true, reason: 'periodic' }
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
  if (lastActivityAt <= now && now - lastActivityAt < idleCompactMin * MINUTE) return { due: false, reason: 'recently-active' }
  if (lastCompactedAt !== null && lastActivityAt <= lastCompactedAt) return { due: false, reason: 'nothing-new' }
  if (contextTokens === null || contextTokens < compactMinTokens) return { due: false, reason: 'too-small' }
  if (typeof contextWindow !== 'number' || !(contextWindow > 0)) return { due: true, reason: null, windowUnknown: true }
  if (contextTokens * 100 < compactMinPercent * contextWindow) return { due: false, reason: 'below-ratio' }
  return { due: true, reason: null }
}

/**
 * Pre-wake compaction after a host restart (PLAN section 5, second
 * checkpoint): same conditions, except the agent is not yet live and "idle"
 * is implied because the turn has not started.
 * @param {Omit<Parameters<typeof compactionDecision>[0], 'inMemory'|'idle'>} args
 */
export function compactBeforeFirstWake(args) {
  return compactionDecision({ ...args, inMemory: true, idle: true })
}

/**
 * Channels whose failStreak reached the alert threshold, for the report message.
 * @param {TdChannel[]} channels
 * @returns {string[]}
 */
export function failingChannels(channels) {
  return channels.filter((c) => !c.deleted && c.failStreak >= FAIL_STREAK_ALERT).map((c) => c.id)
}

/**
 * Timestamps later than `now` (the clock was set forward, then back) are
 * clamped to `now` and written back: they can then neither stall a schedule
 * nor make "there was new activity" true forever.
 * @param {{state:Record<string, any>, channels:TdChannel[], now:number}} args
 * @returns {{statePatch:Record<string, number>, channelPatches:{id:string, patch:Record<string, any>}[]}}
 */
export function clampFutureTimestamps({ state, channels, now }) {
  const STATE_KEYS = ['lastScriptRoundAt', 'lastDiscoveryAt', 'mainLastWakeAt', 'mainLastActivityAt', 'mainLastCompactedAt']
  const CHANNEL_KEYS = ['lastWakeAt', 'lastActivityAt']
  /** @type {Record<string, number>} */
  const statePatch = {}
  for (const k of STATE_KEYS) if (typeof state[k] === 'number' && state[k] > now) statePatch[k] = now
  /** @type {{id:string, patch:Record<string, any>}[]} */
  const channelPatches = []
  for (const c of channels) {
    /** @type {Record<string, any>} */
    const patch = {}
    for (const k of CHANNEL_KEYS) {
      const v = /** @type {any} */ (c)[k]
      if (typeof v === 'number' && v > now) patch[k] = now
    }
    if (c.scripts.some((sc) => typeof sc.lastRunAt === 'number' && sc.lastRunAt > now)) {
      patch.scripts = c.scripts.map((sc) => (typeof sc.lastRunAt === 'number' && sc.lastRunAt > now ? { ...sc, lastRunAt: now } : sc))
    }
    if (Object.keys(patch).length) channelPatches.push({ id: c.id, patch })
  }
  return { statePatch, channelPatches }
}
