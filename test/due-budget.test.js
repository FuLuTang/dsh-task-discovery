import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  isScriptRoundDue, nextScriptRoundAt, channelWakeReason, deliveryDecision, discoveryDecision, compactionDecision,
} from '../host/core/due.js'
import {
  localDateKey, nextLocalMidnight, recordUsage, pruneUsage, dailyStatus, usageReport, canStartWake, checkGuard, remainingToday,
  changeUsageZone, dayUsage,
} from '../host/core/budget.js'
import { newChannel, builtinConversationChannel } from '../host/core/channels.js'
import { DEFAULT_CONFIG } from '../host/core/config-schema.js'
import { HOUR, MINUTE, DAY } from '../host/core/util.js'

const T0 = Date.UTC(2026, 11, 4, 10, 0, 0)
const sc = { id: 's', argv: ['x'], mode: 'json', description: '', timeoutSec: 60, progress: null, lastRunAt: null, lastError: null }
const pend = { scriptId: 's', at: T0, externalId: null, url: null, time: null, text: 't' }
const ch = (over = {}) => ({ ...newChannel({ id: over.id ?? 'c', fields: {}, now: T0 }), ...over })

test('script round due / next', () => {
  assert.ok(isScriptRoundDue({ lastScriptRoundAt: null, scriptIntervalMin: 60, now: T0 }))
  assert.ok(!isScriptRoundDue({ lastScriptRoundAt: T0, scriptIntervalMin: 60, now: T0 + 59 * MINUTE }))
  assert.ok(isScriptRoundDue({ lastScriptRoundAt: T0, scriptIntervalMin: 60, now: T0 + 60 * MINUTE }))
  assert.ok(isScriptRoundDue({ lastScriptRoundAt: T0, scriptIntervalMin: 60, now: T0 + 10 * DAY }), 'overdue after sleep runs once')
  assert.equal(nextScriptRoundAt({ lastScriptRoundAt: T0, scriptIntervalMin: 60, now: T0, operational: true }), T0 + HOUR)
  assert.equal(nextScriptRoundAt({ lastScriptRoundAt: T0, scriptIntervalMin: 60, now: T0 + 2 * HOUR, operational: true }), T0 + 2 * HOUR)
  assert.equal(nextScriptRoundAt({ lastScriptRoundAt: null, scriptIntervalMin: 60, now: T0, operational: true }), T0)
  assert.equal(nextScriptRoundAt({ lastScriptRoundAt: T0, scriptIntervalMin: 60, now: T0, operational: false }), null)
})

test('channel wake reasons: every combination', () => {
  const o = { quietWakeHours: 6, conversationWakeHours: 6, now: T0 + 10 * HOUR }
  assert.equal(channelWakeReason(ch({ enabled: false, pending: [pend] }), o), null)
  assert.equal(channelWakeReason(ch({ deleted: true, pending: [pend] }), o), null)
  assert.equal(channelWakeReason(ch({ pending: [pend] }), o), 'pending', 'never woken')
  assert.equal(channelWakeReason(ch({ pending: [pend], lastWakeAt: o.now - 1, minWakeIntervalMin: 0 }), o), 'pending')
  assert.equal(channelWakeReason(ch({ pending: [pend], lastWakeAt: o.now - 30 * MINUTE, minWakeIntervalMin: 60 }), o), null, 'pending but too soon')
  assert.equal(channelWakeReason(ch({ pending: [pend], lastWakeAt: o.now - 60 * MINUTE, minWakeIntervalMin: 60 }), o), 'pending')
  assert.equal(channelWakeReason(ch({ scripts: [sc], lastWakeAt: o.now - 5 * HOUR }), o), null)
  assert.equal(channelWakeReason(ch({ scripts: [sc], lastWakeAt: o.now - 6 * HOUR }), o), 'self-check')
  assert.equal(channelWakeReason(ch({ lastWakeAt: o.now - 6 * HOUR }), o), 'no-script')
  assert.equal(channelWakeReason(ch({}), { ...o, now: T0 + HOUR }), 'no-script', 'a channel without scripts that was never woken gets its first check at once')
  assert.equal(channelWakeReason(ch({ scripts: [sc] }), { ...o, now: T0 + HOUR }), null, 'with scripts, quiet is measured from createdAt')
  assert.equal(channelWakeReason(ch({ lastWakeAt: T0 + HOUR }), { ...o, now: T0 + 2 * HOUR }), null, 'after its first wake the quiet interval applies')
  assert.equal(channelWakeReason(ch({}), o), 'no-script')
  const conv = builtinConversationChannel(T0)
  const at = T0 + 100 * HOUR
  assert.equal(channelWakeReason(conv, { ...o, now: at }), null, 'conversation channel never self-checks')
  assert.equal(channelWakeReason({ ...conv, pending: [pend], lastWakeAt: at - 5 * HOUR }, { ...o, now: at }), null, 'conversationWakeHours minimum')
  assert.equal(channelWakeReason({ ...conv, pending: [pend], lastWakeAt: at - 6 * HOUR }, { ...o, now: at }), 'pending')
  assert.equal(channelWakeReason({ ...conv, pending: [pend], lastWakeAt: at - 2 * HOUR, minWakeIntervalMin: 9999 }, { ...o, conversationWakeHours: 2, now: at }), 'pending', 'record value ignored for the builtin')
})

test('delivery decision: feedback after feedbackWakeHours', () => {
  const base = { feedbackCount: 0, mainLastWakeAt: T0 - HOUR, feedbackWakeHours: 6, mainBusy: false, mainLastUserMessageAt: null, userActiveWindowMin: 15, now: T0 }
  assert.deepEqual(deliveryDecision(base), { deliver: false, reason: 'empty' })
  assert.deepEqual(deliveryDecision({ ...base, feedbackCount: 1 }), { deliver: false, reason: 'feedback-waiting' })
  assert.deepEqual(deliveryDecision({ ...base, feedbackCount: 1, mainLastWakeAt: T0 - 6 * HOUR }), { deliver: true, reason: null })
  const ready = { ...base, feedbackCount: 1, mainLastWakeAt: null }
  assert.equal(deliveryDecision(ready).deliver, true, 'never woken')
  assert.equal(deliveryDecision({ ...ready, mainBusy: true }).reason, 'main-busy')
  assert.equal(deliveryDecision({ ...ready, mainLastUserMessageAt: T0 - 14 * MINUTE }).reason, 'user-active')
  assert.equal(deliveryDecision({ ...ready, mainLastUserMessageAt: T0 - 15 * MINUTE }).deliver, true)
  assert.equal(deliveryDecision({ ...ready, wakeAllowed: false }).reason, 'budget')
})

test('discovery decision', () => {
  const b = { firstDiscoveryDone: true, lastDiscoveryAt: T0, discoveryIntervalDays: 3, now: T0 + 3 * DAY }
  assert.deepEqual(discoveryDecision({ ...b, firstDiscoveryDone: false, discoveryIntervalDays: 0 }), { due: true, reason: 'first' })
  assert.deepEqual(discoveryDecision(b), { due: true, reason: 'periodic' })
  assert.equal(discoveryDecision({ ...b, now: T0 + 2 * DAY }).due, false)
  assert.equal(discoveryDecision({ ...b, discoveryIntervalDays: 0 }).due, false)
  assert.equal(discoveryDecision({ ...b, lastDiscoveryAt: null }).due, true)
})

test('compaction decision: four conditions', () => {
  const b = { inMemory: true, idle: true, lastActivityAt: T0, lastCompactedAt: null, contextTokens: 9000, idleCompactMin: 50, compactMinTokens: 8000, now: T0 + 50 * MINUTE }
  assert.deepEqual(compactionDecision(b), { due: true, reason: null, windowUnknown: true }, 'window unknown: the other conditions decide')
  assert.equal(compactionDecision({ ...b, inMemory: false }).reason, 'not-live')
  assert.equal(compactionDecision({ ...b, idle: false }).reason, 'busy')
  assert.equal(compactionDecision({ ...b, lastActivityAt: null }).reason, 'no-activity')
  assert.equal(compactionDecision({ ...b, now: T0 + 49 * MINUTE }).reason, 'recently-active')
  assert.equal(compactionDecision({ ...b, lastCompactedAt: T0 }).reason, 'nothing-new')
  assert.equal(compactionDecision({ ...b, lastCompactedAt: T0 - 1 }).due, true)
  assert.equal(compactionDecision({ ...b, contextTokens: 7999 }).reason, 'too-small')
  assert.equal(compactionDecision({ ...b, contextTokens: null }).reason, 'too-small')
})

test('local dates with injected offsets (including function / DST form)', () => {
  const t = Date.UTC(2026, 11, 4, 23, 30)
  assert.equal(localDateKey(t, 0), '2026-12-04')
  assert.equal(localDateKey(t, 60), '2026-12-05')
  assert.equal(localDateKey(t, -600), '2026-12-04')
  assert.equal(localDateKey(Date.UTC(2026, 11, 4, 0, 30), -60), '2026-12-03')
  assert.equal(nextLocalMidnight(t, 60), Date.UTC(2026, 11, 5, 23, 0))
  assert.equal(nextLocalMidnight(t, 0), Date.UTC(2026, 11, 5, 0, 0))
  // offset switching from +60 to +120 at a fixed instant
  const dst = (/** @type {number} */ ms) => (ms >= Date.UTC(2026, 2, 29, 1) ? 120 : 60)
  assert.equal(nextLocalMidnight(Date.UTC(2026, 2, 28, 12), dst), Date.UTC(2026, 2, 28, 23))
  assert.equal(localDateKey(Date.UTC(2026, 2, 29, 22, 30), dst), '2026-03-30')
})

test('usage across local day boundary, prune (30 days), daily cap, 30-day report', () => {
  const tz = 60
  const lateUtc = Date.UTC(2026, 11, 4, 22, 59) // 23:59 local
  const afterMidnight = Date.UTC(2026, 11, 4, 23, 1) // 00:01 local next day
  let u = recordUsage({}, { calls: 3, inputTokens: 100, outputTokens: 10, cacheReadTokens: 50 }, lateUtc, tz)
  u = recordUsage(u, { calls: 1 }, afterMidnight, tz)
  assert.equal(u['2026-12-04'].used, 152.5)
  assert.equal(u['2026-12-05'].calls, 1)
  // old buckets without cacheReadTokens are upgraded on write
  assert.equal(recordUsage({ '2026-12-04': { calls: 1, inputTokens: 0, outputTokens: 0 } }, { cacheReadTokens: 2 }, lateUtc, tz)['2026-12-04'].cacheReadTokens, 2)
  assert.equal(dailyStatus(u, 3, lateUtc, tz).exhausted, true)
  assert.equal(dailyStatus(u, 3, afterMidnight, tz).exhausted, false, 'new local day resets')
  assert.equal(dailyStatus(u, 3, lateUtc, tz).resetsAt, Date.UTC(2026, 11, 4, 23, 0))
  assert.equal(dailyStatus({}, 0, T0, 0).exhausted, true, 'limit 0 blocks automation')
  assert.equal(remainingToday(u, 160, lateUtc, tz), 7.5)
  assert.equal(remainingToday(u, 2, lateUtc, tz), 0, 'never negative')
  const old = { '2026-11-01': { calls: 1, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, '2026-11-06': { calls: 1, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 } }
  const pruned = pruneUsage({ ...old, ...u }, undefined, afterMidnight, tz)
  assert.deepEqual(Object.keys(pruned).sort(), ['2026-11-06', '2026-12-04', '2026-12-05'], '30 days kept')
  const rep = usageReport({ ...old, ...u }, 300, afterMidnight, tz)
  assert.equal(rep.days.length, 30)
  assert.equal(rep.days[0].date, '2026-11-06')
  assert.equal(rep.days[29].date, '2026-12-05')
  assert.equal(rep.days[28].cacheReadTokens, 50)
  assert.equal(rep.days[10].date, '2026-11-16')
  assert.equal(rep.days[10].hours, null)
  assert.equal(rep.days[0].turns, null)
  assert.equal(rep.today.limit, 300)
  // across a DST change the dates stay contiguous
  const dst = (/** @type {number} */ ms) => (ms >= Date.UTC(2026, 9, 25, 1) ? 60 : 120)
  const r2 = usageReport({}, 1, Date.UTC(2026, 10, 1, 12), dst).days.map((d) => d.date)
  assert.equal(new Set(r2).size, 30)
  assert.equal(r2.at(-1), '2026-11-01')
  assert.equal(r2[0], '2026-10-03')
})

test('Paris 23/25-hour days, repeated 02:00, separate follow-up and unknown summary', () => {
  const config = { timeZone: 'Europe/Paris', budgetUnits: 50 }
  for (const [at, hours] of [['2026-03-28T23:00Z',23], ['2026-10-24T22:00Z',25]]) {
    const start = Date.parse(at)
    assert.equal(nextLocalMidnight(start, config.timeZone), start + hours * HOUR)
    assert.equal(dayUsage({ now: start + hours * HOUR / 2, config }).dayFraction, 0.5)
    const usage = recordUsage({}, { inputTokens: 2 }, start, config.timeZone)
    assert.equal(usageReport(usage, 50, start, config.timeZone).today.hours.length, hours)
  }
  const now = Date.parse('2026-10-25T01:10Z')
  let u = recordUsage({}, { source: 'review', inputTokens: 10, outputTokens: 5, cacheWriteTokens: 2, turns: 1 }, now - HOUR, config.timeZone)
  u = recordUsage(u, { source: 'ask', cacheReadTokens: 9, turns: 1 }, now, config.timeZone)
  u = recordUsage(u, { source: 'compaction', compactions: 1, unknown: 1 }, now, config.timeZone)
  const stored = u[localDateKey(now, config.timeZone)]
  stored.used = 32.9
  stored.sources.review.used = 32
  stored.hours['2:60'].used = 0.9
  const { today } = usageReport(u, 50, now, config.timeZone)
  assert.deepEqual(today.hours.filter(h => h.hour === 2).map(h => h.used), [37.5, 0.45])
  assert.equal(stored.hours['2:60'].used, 0.9)
  assert.deepEqual(today.hours.filter(h => h.hour === 2).map(h => h.offset), [120,60])
  assert.deepEqual(today.sources.map(s => [s.name, s.used]), [['review',37.5],['ask',0.45],['compaction',0]])
  assert.deepEqual([today.unknown,today.turns,today.compactions,today.used], [1,2,1,37.95])
  assert.equal(dayUsage({ usage: u, config, now }).used, 37.95)
  const state = { usage: u, extraCompactionDay: today.date }
  changeUsageZone(state, now, config.timeZone, 'America/New_York')
  assert.equal(state.extraCompactionDay, '2026-10-24')
  assert.equal(dailyStatus(u, 32, now, 'America/New_York').exhausted, true)
  changeUsageZone(state, now, 'America/New_York', config.timeZone)
  assert.equal(dayUsage({ usage: u, config, now }).used, 37.95)
  assert.equal(usageReport(u, 50, now, config.timeZone).today.sources[0].used, 37.5)
})

test('daily cap blocks new wakes only; single-turn runaway guard', () => {
  const usage = { [localDateKey(T0, 0)]: { calls: 1, inputTokens: 13000000, outputTokens: 0, cacheReadTokens: 0 } }
  assert.equal(canStartWake({ usage, config: DEFAULT_CONFIG, now: T0, tz: 0 }).allowed, false)
  assert.equal(canStartWake({ usage, config: DEFAULT_CONFIG, now: T0, tz: 0, manual: true }).allowed, true)
  assert.equal(canStartWake({ usage: {}, config: DEFAULT_CONFIG, now: T0, tz: 0 }).allowed, true)
  const c = { startedAt: T0, config: DEFAULT_CONFIG }
  assert.deepEqual(checkGuard({ ...c, calls: 99, now: T0 + 39 * MINUTE }), { exceeded: false, reason: null })
  assert.deepEqual(checkGuard({ ...c, calls: 100, now: T0 + MINUTE }), { exceeded: true, reason: 'calls' })
  assert.deepEqual(checkGuard({ ...c, calls: 1, now: T0 + 40 * MINUTE }), { exceeded: true, reason: 'time' })
})

test('compaction decision: the share of the context window (compactMinPercent)', () => {
  const b = { inMemory: true, idle: true, lastActivityAt: T0, lastCompactedAt: null, contextTokens: 39_999, contextWindow: 100_000, idleCompactMin: 50, compactMinTokens: 8000, compactMinPercent: 40, now: T0 + 50 * MINUTE }
  assert.deepEqual(compactionDecision(b), { due: false, reason: 'below-ratio' })
  const threshold = DEFAULT_CONFIG.compactMinPercent * 1000
  assert.equal(compactionDecision({ ...b, compactMinPercent: undefined, contextTokens: threshold - 1 }).reason, 'below-ratio')
  assert.equal(compactionDecision({ ...b, compactMinPercent: undefined, contextTokens: threshold }).due, true)
  assert.deepEqual(compactionDecision({ ...b, contextTokens: 40_000 }), { due: true, reason: null })
  assert.deepEqual(compactionDecision({ ...b, compactMinPercent: 10, contextTokens: 10_000 }), { due: true, reason: null })
  assert.equal(compactionDecision({ ...b, contextTokens: 7_000, contextWindow: 10_000 }).reason, 'too-small', 'compactMinTokens still applies')
  assert.equal(compactionDecision({ ...b, contextWindow: null }).windowUnknown, true)
  assert.equal(compactionDecision({ ...b, contextWindow: 0 }).windowUnknown, true)
  assert.equal(compactionDecision({ ...b, idle: false }).reason, 'busy')
})

test('reviewDecision: quota per local day, 6 hours between reviews of a day, rest days after skipped discoveries; no lead or budget condition', async () => {
  const { reviewDecision, reviewIntervalDays, reviewQuota, REVIEW_MAX_INTERVAL_DAYS } = await import('../host/core/due.js')
  const base = { quota: 1, reviewAts: [], mainBusy: false, mainLastUserMessageAt: null, userActiveWindowMin: 15, tz: 0, now: Date.UTC(2026, 11, 4, 10) }
  const t = base.now
  assert.deepEqual(reviewDecision(base), { due: true, reason: null }, 'due with nothing reviewed yet (no lead needed)')
  assert.equal(reviewDecision({ ...base, quota: 0 }).reason, 'no-quota')
  assert.equal(reviewDecision({ ...base, reviewAts: [t - HOUR] }).reason, 'quota-used')
  assert.equal(reviewDecision({ ...base, quota: 2, reviewAts: [t - HOUR] }).reason, 'too-soon')
  assert.equal(reviewDecision({ ...base, quota: 2, reviewAts: [t - 6 * HOUR + MINUTE] }).reason, 'too-soon')
  assert.deepEqual(reviewDecision({ ...base, quota: 2, now: t + 6 * HOUR, reviewAts: [t] }), { due: true, reason: null })
  assert.equal(reviewDecision({ ...base, quota: 2, now: t + 7 * HOUR, reviewAts: [t, t + 6 * HOUR] }).reason, 'quota-used')
  // yesterday's review: due today; with a 3-day interval it rests until the third day
  assert.equal(reviewDecision({ ...base, reviewAts: [t - DAY] }).due, true)
  assert.equal(reviewDecision({ ...base, reviewAts: [t - DAY], intervalDays: 3 }).reason, 'resting')
  assert.equal(reviewDecision({ ...base, reviewAts: [t - 3 * DAY], intervalDays: 3 }).due, true)
  assert.equal(reviewDecision({ ...base, mainBusy: true }).reason, 'main-busy')
  assert.equal(reviewDecision({ ...base, mainLastUserMessageAt: t - 5 * MINUTE }).reason, 'user-active')
  assert.deepEqual([0, 2, 3, 6, 9, 30].map(reviewIntervalDays), [1, 1, 2, 3, 4, REVIEW_MAX_INTERVAL_DAYS])
  assert.deepEqual([reviewQuota({ investigationsPerDay: 2 }), reviewQuota({ investigationsPerDay: 0 })], [2, 0])
})

test('runsScriptRounds: ok, or only the models unavailable (sandbox notes aside); anything else stops the rounds', async () => {
  const { runsScriptRounds } = await import('../host/core/config-schema.js')
  const mu = { code: 'model-unavailable' }
  assert.equal(runsScriptRounds('ok', []), true)
  assert.equal(runsScriptRounds('error', [mu]), true)
  assert.equal(runsScriptRounds('error', [mu, { code: 'sandbox-partial' }]), true)
  assert.equal(runsScriptRounds('error', [mu, { code: 'preset-failed' }]), false)
  assert.equal(runsScriptRounds('error', [{ code: 'store-failed' }]), false)
  assert.equal(runsScriptRounds('unconfigured', [{ code: 'main-missing' }]), false, 'frozen without a main conversation')
  assert.equal(runsScriptRounds('disabled', []), false)
})

test('briefOwed and the overview wake: a new or recreated conversation, or a cleared mark, owes the picture; legacy channels do not', async () => {
  const { briefOwed } = await import('../host/core/due.js')
  assert.equal(briefOwed(ch({ sessionId: null }), 'none'), true, 'no conversation yet')
  assert.equal(briefOwed(ch({ sessionId: 'S1', briefedSessionId: 'S1' }), 'archived'), true, 'its conversation will be recreated')
  assert.equal(briefOwed(ch({ sessionId: 'S1', briefedSessionId: null }), 'ok'), true, 'asked for again')
  assert.equal(briefOwed(ch({ sessionId: 'S2', briefedSessionId: 'S1' }), 'ok'), true, 'another conversation gave it')
  assert.equal(briefOwed(ch({ sessionId: 'S1', briefedSessionId: 'S1' }), 'ok'), false)
  const legacy = ch({ sessionId: 'S1' })
  delete legacy.briefedSessionId
  assert.equal(briefOwed(legacy, 'ok'), false, 'a channel from before the field counts as briefed')
  const o = { quietWakeHours: 6, conversationWakeHours: 6, now: T0 }
  assert.equal(channelWakeReason(ch({ lastWakeAt: T0, minWakeIntervalMin: 60, pending: [pend] }), { ...o, briefOwed: true }), 'overview', 'before pending and the minimum interval')
  assert.equal(channelWakeReason(builtinConversationChannel(T0), { ...o, briefOwed: true }), 'overview', 'the conversation channel too')
  assert.equal(channelWakeReason(ch({ enabled: false }), { ...o, briefOwed: true }), null)
})

test('reviewDecision: an opening review skips the quota and rest days, waits for the reports, still yields to a busy main or an active user', async () => {
  const { reviewDecision } = await import('../host/core/due.js')
  const base = { quota: 1, reviewAts: [T0 - HOUR], mainBusy: false, mainLastUserMessageAt: null, userActiveWindowMin: 10, now: T0, tz: 0, intervalDays: 4 }
  assert.equal(reviewDecision(base).reason, 'quota-used')
  assert.deepEqual(reviewDecision({ ...base, opening: true }), { due: true, reason: null })
  assert.equal(reviewDecision({ ...base, opening: true, reportsComing: true }).reason, 'reports-coming')
  assert.equal(reviewDecision({ ...base, opening: true, mainBusy: true }).reason, 'main-busy')
  assert.equal(reviewDecision({ ...base, opening: true, mainLastUserMessageAt: T0 - MINUTE }).reason, 'user-active')
})
