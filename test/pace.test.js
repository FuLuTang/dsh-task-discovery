import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaultState, createMemoryBackend, createStore } from '../host/store.js'
import { DEFAULT_CONFIG, INTENSITY_PRESETS } from '../host/core/config-schema.js'
import { activityFactor, batchHours, channelFactors, computePace, feedbackFactor, markPresent, presenceFactor, recordChange, recordSignal, reviewPace, staleFactor } from '../host/core/pace.js'
import { DAY, HOUR } from '../host/core/util.js'
import * as ops from '../host/ops.js'

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} vs ${b}`)
const initial = () => ({ ...defaultState(), lastUserSeenAt: 0, paceRates: { at: 0, channels: {} } })
const pace = (state, now, cfg = {}, more = {}) => computePace({ state, now, cfg: { ...DEFAULT_CONFIG, ...cfg }, events: [], channels: [], leads: [], tz: 0, ...more })

test('presence is continuous after twelve hours, falls by half of the excess in 2.5 days, and restores on return', () => {
  assert.equal(presenceFactor(0.5), 1)
  near(presenceFactor(3), 0.59)
  near(presenceFactor(140), 0.18)
  const s = initial()
  markPresent(s, DAY - 1)
  assert.equal(s.catchUp, undefined)
  markPresent(s, 2 * DAY - 1)
  assert.equal(s.catchUp.since, DAY - 1)
  markPresent(s, 2 * DAY)
  assert.equal(s.catchUp.since, DAY - 1)
})

test('feedback uses explicit actions only and decays the observations, not the prior', () => {
  const click = { status: 'clicked', statusAt: 0 }
  const skip = { status: 'skipped', statusAt: 0 }
  const down = { ...skip, statusReason: 'not-interested' }
  assert.equal(feedbackFactor([{ status: 'active' }, { status: 'invalid' }], 0), 1)
  near(feedbackFactor([click], 0), 9 / 7)
  near(feedbackFactor([click], 14 * DAY), 7.5 / 6.5)
  near(feedbackFactor([skip, skip], 0), 6 / 7)
  near(feedbackFactor([down, down, down], 0), 6 / 10.5)
  assert.equal(feedbackFactor(Array(10).fill(down), 0), 0.55)
  assert.equal(feedbackFactor([click, click], 0), 1.35)
  const old = { shownDays: 4 }, recent = { shownDays: 1 }
  assert.equal(staleFactor([old], 3, 6), 1)
  assert.equal(staleFactor([old, recent], 4, 6), 1)
  assert.equal(staleFactor([old, old], 4, 6), 0.75)
})

test('activity counts new content once per item per day, excluding re-verifications and unchanged copies', () => {
  assert.deepEqual([0, 1.5, 4].map(activityFactor), [0.65, 1, 1.35])
  const s = initial()
  const item = { id: 'one', title: 'work', channelId: 'c' }
  recordChange(s, item, null, 0)
  recordChange(s, { ...item, title: 'edit' }, item, HOUR)
  recordChange(s, { ...item, verifiedAt: DAY }, item, DAY)
  recordChange(s, { ...item }, item, DAY)
  near(s.paceRates.changes.fast, 1.5 + Math.LN2 / 3)
  recordChange(s, { ...item, detail: 'new information' }, item, 3 * DAY)
  near(s.paceRates.changes.fast, (1.5 + Math.LN2 / 3) / 2 + Math.LN2 / 3)
  near(s.paceRates.channels.c.changes.fast, 1.5 * Math.LN2 / 3)
})

test('14 days away keeps active checks and pending within two days; manual ceilings and disabled values win', () => {
  const s = initial()
  const now = 14 * DAY
  const p = pace(s, now, { ...INTENSITY_PRESETS.active, investigationsPerDay: 2 })
  assert.equal(p.status.k, 0.1)
  assert.equal(p.status.reason, 'absent_long')
  assert.equal(p.windowHours, 36)
  assert.equal(batchHours(0.5), 0)
  assert.deepEqual(p.status.effective, { scriptIntervalMin: 95, channelCheckHours: 30, reviewEveryDays: 5, discoveryEveryDays: 10 })
  const slow = pace(s, now, { scriptIntervalMin: 1440, quietWakeHours: 80, conversationWakeHours: 70, feedbackWakeHours: 40, discoveryIntervalDays: 65 })
  assert.equal(slow.status.effective.scriptIntervalMin, 1440)
  assert.equal(slow.status.effective.channelCheckHours, 80)
  assert.equal(slow.status.effective.discoveryEveryDays, 65)
  assert.equal(slow.localPace({ id: 'c', minWakeIntervalMin: 4000 }).minWakeIntervalMin, 4000)
  assert.equal(slow.localPace({ id: 'c' }).conversationWakeHours, 70)
  assert.equal(slow.feedbackWakeHours, 40)
  const off = pace(s, now, { investigationsPerDay: 0, discoveryIntervalDays: 0 })
  assert.equal(off.status.effective.discoveryEveryDays, 0)
  assert.equal(off.status.effective.reviewEveryDays, 0)
  markPresent(s, now)
  const back = pace(s, now, {}, { events: [{ status: 'clicked', statusAt: now }] })
  near(back.status.k, 0.7 * 0.65 * 9 / 7)
  assert.equal(back.windowHours, 0)
  for (let i = 0; i < 20; i++) recordSignal(s, 'c', 'changes', now)
  assert.equal(pace(s, now, {}, { events: [{ status: 'clicked', statusAt: now }] }).status.k, 1)
})

test('local backoff, script presence, and review rest days use independent bounds', () => {
  assert.equal(channelFactors({ failStreak: 1 }, {}, 0, 0).factor, 0.5)
  assert.equal(channelFactors({}, { quiet: 2 }, 0, 0).factor, 0.25)
  assert.equal(channelFactors({}, {}, 0.25, 0).noise, 0.8)
  const s = initial()
  const channels = [{ builtin: 'machine', enabled: true, scripts: [{}] }]
  assert.equal(pace(s, 0, {}, { channels }).status.effective.discoveryEveryDays, 9)
  assert.equal(reviewPace(1, 0.3, 6, false).days, 3)
  assert.equal(reviewPace(1, 0.1, 0, true).days, 4)
  assert.equal(reviewPace(1, 0.1, 0, false).days, 7)
  assert.equal(reviewPace(2, 0.70, 0, false).quota, 2)
})

test('legacy state starts now; explicit feedback persists presence across reload and is counted once', async () => {
  const backend = createMemoryBackend({ state: {} })
  let now = DAY
  const store = createStore({ backend, now: () => now })
  await store.load()
  assert.equal(store.getState().lastUserSeenAt, DAY)
  const { event } = await ops.createEventOp(store, { input: { title: 'task', prompt: 'p', channelId: 'conversation' }, scope: 'global', config: DEFAULT_CONFIG })
  now += 2 * DAY
  for (let i = 0; i < 2; i++) await ops.transitionEventOp(store, { id: event.id, to: 'skipped', reason: 'not-interested' })
  const restored = createStore({ backend, now: () => now + HOUR })
  await restored.load()
  assert.equal(restored.getState().lastUserSeenAt, now)
  assert.equal(restored.getState().catchUp.since, DAY)
  assert.equal(restored.getState().feedbackQueue.length, 1)
  assert.equal(ops.currentPace(restored, DEFAULT_CONFIG, now, 0).feedbackWakeHours, DEFAULT_CONFIG.feedbackWakeHours)
})

test('a recreated copy does not count as a new development, but new consequences do', async () => {
  let now = DAY
  const store = createStore({ backend: createMemoryBackend(), now: () => now })
  await store.load()
  const input = { title: 'task', prompt: 'p', channelId: 'conversation', anchor: { externalId: 'stable' } }
  const add = () => ops.createEventOp(store, { input, scope: 'global', config: DEFAULT_CONFIG })
  const { event } = await add()
  await ops.transitionEventOp(store, { id: event.id, to: 'invalid', reason: 'anchor-closed' })
  now += DAY
  input.title = 'B'
  const second = await add()
  await ops.transitionEventOp(store, { id: second.event.id, to: 'invalid', reason: 'anchor-closed' })
  const before = store.getState().paceRates.changes
  assert.equal(before.at, now)
  now += DAY
  input.title = 'task'
  const copy = await add()
  assert.notEqual(copy.event.id, event.id)
  assert.deepEqual(store.getState().paceRates.changes, before)
  await ops.updateEventOp(store, { id: copy.event.id, patch: { detail: 'follow-up' } })
  assert.equal(store.getState().paceRates.changes.at, now)
  assert.equal(store.getEvent(event.id).status, 'invalid')
})
