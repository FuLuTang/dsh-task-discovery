import { test } from 'node:test'
import assert from 'node:assert/strict'
import { paceRows, pacePreview, checksSlowed, channelIntervals } from '../client/src/admin/pace-display.js'
import { pendingWait } from '../client/src/admin/format.js'

test('pending wait is elapsed time, omitted for a missing report', () => {
  assert.equal(pendingWait(null, 60_000, 'zh'), '')
  assert.equal(pendingWait(undefined, 60_000, 'zh'), '')
  assert.equal(pendingWait(0, 9_000_000, 'en'), '2.5 hours')
  assert.equal(pendingWait(0, 9_000_000, 'zh'), '2.5 小时')
  assert.equal(pendingWait(1, 0, 'en'), '0 seconds')
})

test('slider uses only host predictions, in overview order, including unchanged and disabled intervals', () => {
  const effective = { mainWakeHours: 19.2, reviewEveryHours: 0, discoveryEveryHours: 72, scriptIntervalRangeMin: [65, 89], channelPendingRangeHours: [8, 11], channelQuietRangeHours: [12, 19], paceMultiplier: 2 }
  const pace = { effective, preview: { active: { ...effective, mainWakeHours: 14.1, reviewEveryHours: 18, scriptIntervalRangeMin: [53, 65] } } }
  const rows = pacePreview(pace, 'active', 'en', k => k)
  assert.deepEqual(rows.map(r => r[0]), paceRows({ pace }, 'en', k => k).slice(0, 6).map(r => r[0]))
  assert.deepEqual(rows[0], ['pace.main', '19.2', '14.1 unit.hour'])
  assert.deepEqual(rows[1], ['pace.review', 'telemetry.off', '18 unit.hour'])
  assert.deepEqual(rows[3], ['pace.check', '65–89', '53–65 unit.min'])
  assert.deepEqual(pacePreview(pace, 'frugal', 'en', k => k), [])
})

test('effective pace shows channel ranges and separate waiting speed, never multiplied deadlines', () => {
  const effective = { mainWakeHours: 19.32, reviewEveryHours: 0, discoveryEveryHours: 73,
    scriptIntervalRangeMin: [60, 60], channelPendingRangeHours: [7, 9.5], channelQuietRangeHours: [13, 30], paceMultiplier: 2 }
  assert.deepEqual(paceRows({ pace: { effective } }, 'en', k => k), [
    ['pace.main', '19.3 unit.hour'], ['pace.review', 'telemetry.off'], ['pace.discovery', '73 unit.hour'],
    ['pace.check', '60 unit.min'], ['pace.pending', '7–9.5 unit.hour'], ['pace.quiet', '13–30 unit.hour'],
  ])
  assert.deepEqual(paceRows({}, 'en', k => k), [])
  assert.equal(checksSlowed({ pace: { effective } }), true)
  assert.equal(checksSlowed({ effective: { paceMultiplier: 1 } }), false)
  assert.equal(checksSlowed({}), false)
  assert.deepEqual(paceRows({ effective: { mainWakeHours: 12.5 } }, 'fr', k => k), [['pace.main', '12,5 unit.hour']])
})

test('channel cards use only effective intervals for this channel', () => {
  const rows = channel => channelIntervals(channel, 'fr', k => k)
  assert.deepEqual(rows({ scriptIntervalMin: 60, effectiveWakeHours: null }), [])
  assert.deepEqual(rows({ effectiveScriptMin: 53, effectiveWakeHours: 9.5 }), [['wall.interval', '53 unit.min'], ['wall.wake', '9,5 unit.hour']])
  assert.deepEqual(rows({ effectiveScriptMin: null, effectiveWakeHours: 0 }), [['wall.wake', 'telemetry.off']])
})
