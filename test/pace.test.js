import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaultState, createMemoryBackend, createStore } from '../host/store.js'
import { DEFAULT_CONFIG } from '../host/core/config-schema.js'
import { computePace, intervals, paceMultiplier, recordChange, recordClick, recordExposure, recordSupply, recordVisit } from '../host/core/pace.js'
import { DAY, HOUR } from '../host/core/util.js'
import * as ops from '../host/ops.js'

const initial = () => ({ ...defaultState(), lastUserSeenAt: 0, paceRates: { at: 0, channels: {} } })
const pace = (state, now, cfg = {}, more = {}) => computePace({ state, now, cfg: { ...DEFAULT_CONFIG, ...cfg }, events: [], channels: [], leads: [], tz: 0, ...more })

test('low-frequency visits produce a bounded multi-day main interval without an instant return reset', () => {
  const baseline = intervals({ d: 0.25, n: 1, c: 0, cr: 0, e: 0, z: 0, u: 1 })
  assert.ok(baseline.M >= 54 && baseline.M <= 90, `M=${baseline.M}`)
  assert.ok(baseline.S <= baseline.M)
  assert.ok(baseline.Q <= baseline.M)
  assert.ok(baseline.R > 24 && baseline.F > baseline.M)
  const s = initial()
  for (let i = 2; i < 30; i += 4) recordVisit(s, i * DAY, 0)
  const before = pace(s, 30 * DAY).status.effective.mainWakeHours
  recordVisit(s, 30 * DAY, 0)
  const after = pace(s, 30 * DAY).status.effective.mainWakeHours
  assert.ok(after >= 54 && after <= 90)
  assert.equal(after, before)
})

test('daily visit frequency has diminishing returns and repeated or hidden visits do not inflate it', () => {
  const curve = [1, 2, 3, 10, 20].map(n => intervals({ d: 1, n, c: 2 / 3, cr: 2 / 3, e: 0, z: 0, u: 1 }))
  for (let i = 1; i < curve.length; i++) assert.ok(curve[i].M <= curve[i - 1].M)
  const frequency = t => 24 / t
  assert.ok(frequency(curve[3].M) / frequency(curve[1].M) < 1.15)
  assert.ok(frequency(curve[3].M) / frequency(curve[2].M) < 1.15)
  const s = initial()
  recordVisit(s, 0, 0)
  recordVisit(s, 20 * 60 * 1000, 0)
  recordVisit(s, 0, 0)
  assert.equal(s.paceHistory.days[0].visits, 1)
})

test('typical feedback gives an approximately eighteen-hour main interval and sensible work ordering', () => {
  const x = intervals({ d: 1, n: 1.5, c: 2 / 3, cr: 2 / 3, e: 0, z: 0, u: 1 })
  assert.ok(x.M >= 14.4 && x.M <= 21.6, `M=${x.M}`)
  assert.ok(x.P <= x.Q && x.Q < x.M && x.M <= x.R && x.R <= x.F)
  assert.ok(x.S < x.P)
  const generatedOnly = initial()
  recordChange(generatedOnly, { id: 'generated', title: 'x', channelId: 'c' }, null, 0)
  assert.equal(generatedOnly.lastResultAt, 0)
  assert.equal(generatedOnly.paceRates?.changes, undefined)
})

test('click density speeds the main interval gradually without unbounded frequency', () => {
  const rows = [0.6, 2 / 3, 1, 1.6].map(c => intervals({ d: 1, n: 1.5, c, cr: c, e: 0, z: 0, u: 1 }))
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i].M <= rows[i - 1].M)
  assert.ok(rows[0].M / rows[3].M < 1.25)
  const oneBurst = intervals({ d: 1, n: 1.5, c: 1.6, cr: 1.6, e: 0, z: 0, u: 1 })
  assert.ok(oneBurst.M >= 10, `M=${oneBurst.M}`)
})

test('sparse clicks remain distinct from no feedback and still keep the main interval within a day', () => {
  const sparse = intervals({ d: 2 / 3, n: 1.5, c: 1 / 3, cr: 1 / 3, e: 0, z: 0, u: 1 })
  const typical = intervals({ d: 2 / 3, n: 1.5, c: 2 / 3, cr: 2 / 3, e: 0, z: 0, u: 1 })
  assert.ok(sparse.M > typical.M)
  assert.ok(sparse.M <= 24, `M=${sparse.M}`)
})

test('real repeated exposure slows checks but not review; duplicate same-day display is deduped', () => {
  const base = intervals({ d: 1, n: 1.5, c: 0, cr: 1 / 3, e: 0, z: 0, u: 1 })
  const exposed = intervals({ d: 1, n: 1.5, c: 0, cr: 1 / 3, e: 1, z: 0, u: 1 })
  assert.ok(exposed.S > base.S && exposed.Q > base.Q && exposed.M > base.M)
  assert.equal(exposed.R, base.R)
  const s = initial()
  recordExposure(s, 0, 0)
  recordExposure(s, HOUR, 0)
  recordExposure(s, DAY, 0)
  assert.equal(Object.values(s.paceHistory.days).filter(b => b.shown).length, 2)
  const newlyClicked = intervals({ d: 1, n: 1.5, c: 1 / 3, cr: 1 / 3, e: 0, z: 0, u: 1 })
  assert.ok(newlyClicked.M < intervals({ d: 1, n: 1.5, c: 0, cr: 1 / 3, e: 1, z: 0, u: 1 }).M)
  assert.equal(newlyClicked.R, exposed.R)
})

test('review stays on a plateau through one click every eight days, independent of check pacing', () => {
  const rates = [1, 5, 8, 16, Infinity].map(period => {
    const s = initial()
    for (let i = 0; i < 32; i++) {
      recordVisit(s, i * DAY, 0)
      if ((i + 1) % period === 0) recordClick(s, i * DAY, 0)
    }
    return pace(s, 32 * DAY).status.effective.reviewEveryHours
  })
  assert.ok(Math.max(...rates.slice(0, 3)) / Math.min(...rates.slice(0, 3)) < 1.15)
  assert.ok(rates[2] < rates[3] && rates[3] < rates[4])
})

test('channel quiet days slow only that channel, successful fresh arrivals restore pending timing', () => {
  const s = initial()
  const now = 20 * DAY
  const a = { id: 'a', enabled: true, scripts: [{}] }
  const b = { id: 'b', enabled: true, scripts: [{}] }
  for (let day = 0; day < 20; day++) recordVisit(s, day * DAY, 0)
  const baseline = pace(structuredClone(s), now, {}, { channels: [a, b] })
  for (let day = 0; day < 7; day++) recordSupply(s, 'a', now - (7 - day) * DAY, false, 0)
  const quiet = pace(s, now, {}, { channels: [a, b] })
  assert.ok(quiet.localPace(a).scriptIntervalMin >= baseline.localPace(a).scriptIntervalMin)
  assert.ok(quiet.localPace(a).quietWakeHours >= baseline.localPace(a).quietWakeHours)
  assert.equal(quiet.localPace(b).quietWakeHours, baseline.localPace(b).quietWakeHours)
  assert.ok(quiet.localPace(a).quietWakeHours / baseline.localPace(a).quietWakeHours >= 2)
  const ratio = p => 60 * p.localPace(a).quietWakeHours / p.localPace(a).scriptIntervalMin
  assert.ok(ratio(baseline) > 8 && ratio(baseline) < 18)
  assert.ok(ratio(quiet) > 25 && ratio(quiet) < 55 && ratio(quiet) > 2 * ratio(baseline))
  const heat = s.paceRates.channels.a.heat
  recordSupply(s, 'a', now, true, 0)
  assert.ok(s.paceRates.channels.a.heat > heat)
  const pending = pace(s, now, {}, { channels: [a, b] }).localPace(a)
  assert.ok(pending.quietWakeHours <= quiet.localPace(a).quietWakeHours)
  assert.ok(pending.scriptIntervalMin < quiet.localPace(a).scriptIntervalMin * 2)
})

test('usage multiplier is neutral at or behind schedule, rises smoothly, and stays finite', () => {
  assert.equal(paceMultiplier({ used: 0.5, limit: 1, dayFraction: 0.5 }), 1)
  const values = [0, 0.05, 0.1, 0.2, 1].map(ahead => paceMultiplier({ used: 0.5 + ahead, limit: 1, dayFraction: 0.5 }))
  assert.equal(values[0], 1)
  for (let i = 1; i < values.length; i++) assert.ok(values[i] > values[i - 1])
  assert.ok(values.every(value => Number.isFinite(value) && value < 4))
  assert.equal(paceMultiplier({ used: .2, limit: 1, dayFraction: .5 }), 1)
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
  await ops.observeOp(store, { id: event.id, action: 'link_click' })
  await ops.transitionEventOp(store, { id: event.id, to: 'invalid', reason: 'anchor-closed' })
  now += DAY
  input.title = 'B'
  const second = await add()
  await ops.transitionEventOp(store, { id: second.event.id, to: 'invalid', reason: 'anchor-closed' })
  const before = store.getState().lastResultAt
  assert.equal(before, now)
  now += DAY
  input.title = 'task'
  const copy = await add()
  assert.notEqual(copy.event.id, event.id)
  assert.equal(store.getState().lastResultAt, before)
  await ops.updateEventOp(store, { id: copy.event.id, patch: { detail: 'follow-up' } })
  assert.equal(store.getState().lastResultAt, now)
  assert.equal(store.getEvent(event.id).status, 'invalid')
})
