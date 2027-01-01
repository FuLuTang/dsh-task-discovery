import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clockText, readPeriod } from '../client/src/admin/slow-period.js'
import { SLOW_DEFAULTS } from '../host/core/slow-defaults.js'

test('slow schedule preserves the host template and accepts midnight as the end of day', () => {
  for (const period of SLOW_DEFAULTS.slowPeriods) {
    assert.deepEqual(readPeriod({ days: period.days, start: clockText(period.startMin), end: clockText(period.endMin) }), period)
  }
  assert.deepEqual(readPeriod({ days: [7], start: '0：00', end: '24:00' }), { days: [7], startMin: 0, endMin: 1440 })
})

test('slow schedule rejects empty, reversed and out-of-day ranges', () => {
  for (const [start, end] of [['', '09:00'], ['08:60', '10:00'], ['09:00', '09:00'], ['18:00', '03:00'], ['09:00', '24:01']]) {
    assert.equal(readPeriod({ days: [1], start, end }), null)
  }
})
