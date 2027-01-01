import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_CONFIG, applyConfigPatch } from '../host/core/config-schema.js'
import { advanceClock } from '../host/core/due.js'
import { computePace } from '../host/core/pace.js'
import { modelTime, slowFactorAt } from '../host/core/slow-period.js'
import { HOUR, MINUTE } from '../host/core/util.js'

const cfg = { ...DEFAULT_CONFIG, slowEnabled: true }
const monday = Date.parse('2026-12-28T00:00:00+08:00')
const at = h => monday + h * HOUR

test('节约时段默认关闭；仅接受规定倍率、时区及非空的同日区间', () => {
  assert.equal(DEFAULT_CONFIG.slowEnabled, false)
  for (const slowFactor of [4, 2, 1.25]) assert.ok(applyConfigPatch({ slowFactor }, cfg).ok)
  const period = { days: [1, 7], startMin: 0, endMin: 1440 }
  assert.ok(applyConfigPatch({ slowPeriods: [period], slowTimeZone: 'Europe/Paris' }, cfg).ok)
  for (const patch of [{ slowTimeZone: null }, { slowTimeZone: 'not/a/zone' }, { slowFactor: 0 },
    ...[[], Array(33).fill(period), ...[{ days: [0] }, { days: [2, 2] }, { days: [] }, { startMin: 1.2 }, { endMin: 1500 }, { startMin: 60, endMin: 50 }].map(p => [{ ...period, ...p }])].map(slowPeriods => ({ slowPeriods }))]) {
    assert.equal(applyConfigPatch(patch, cfg).ok, false)
  }
})

test('跨边界、午休、午夜、周末和重叠时段按实际交集计算，叠加上一段预算倍率', () => {
  assert.deepEqual([8, 9, 12, 14, 18, 24 * 5 + 10].map(h => slowFactorAt(at(h), cfg)), [1, 2, 1, 2, 1, 1])
  assert.equal(modelTime(at(12) - 10 * MINUTE, at(12) + 10 * MINUTE, cfg), 15 * MINUTE)
  assert.equal(modelTime(at(0), at(168), cfg), 150.5 * HOUR)
  assert.equal(modelTime(at(0), at(24), { ...cfg, slowPeriods: [...cfg.slowPeriods, ...cfg.slowPeriods] }), 20.5 * HOUR)
  const prev = { at: at(8), elapsed: 0, rate: 1.5 }
  assert.deepEqual(advanceClock(prev, at(13), 4, cfg), { at: at(13), elapsed: 3.5 * HOUR / 1.5, rate: 4 })
  assert.equal(advanceClock(prev, at(13), 4).elapsed, 5 * HOUR / 1.5)
})

test('巴黎夏令时跳过和重复的 02:00–03:00 分别计零次、两次', () => {
  const paris = { ...cfg, slowTimeZone: 'Europe/Paris', slowPeriods: [{ days: [7], startMin: 120, endMin: 180 }] }
  for (const [month, day, hours] of [[2, 29, 4], [9, 25, 3]]) {
    const from = Date.UTC(2026, month, day)
    assert.equal(modelTime(from, from + 4 * HOUR, paris), hours * HOUR)
  }
})

test('状态与三档预览一致；首配前、开场回顾前不放慢；重启补课不享受首配豁免', () => {
  const status = (state, settings = cfg) => computePace({ state: { usage: {}, ...state }, cfg: settings, channels: [], now: at(10), tz: 0 }).status
  const opening = { firstDiscoveryDone: true, openingReviewOwed: true }
  for (const s of [status({}), status(opening), status({ firstDiscoveryDone: true }, DEFAULT_CONFIG)]) {
    assert.equal(s.effective.slowActive, false)
    assert.equal(s.effective.slowFactorNow, 1)
  }
  const s = status({ ...opening, reviewAts: [at(-10)] })
  for (const row of [s.effective, ...Object.values(s.preview)]) {
    assert.equal(row.slowActive, true)
    assert.equal(row.slowFactorNow, 2)
    assert.equal(row.paceMultiplier, 1)
  }
})
