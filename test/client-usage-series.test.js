import { test } from 'node:test'
import assert from 'node:assert/strict'
import { usageSeries } from '../client/src/admin/usage-chart.js'
import { compactUnits, zoneLabel } from '../client/src/admin/format.js'
import { parseBudget } from '../client/src/admin/validate.js'

test('compact limits and editable ten-thousand units round trip', () => {
  assert.equal(compactUnits(2997000, 'zh'), '300万')
  assert.equal(compactUnits(13000000, 'zh'), '1300万')
  assert.equal(compactUnits(2997000, 'en'), '3M')
  assert.equal(zoneLabel('Europe/Paris', 'zh'), '巴黎时间')
  assert.equal(parseBudget('1300').value, 13_000_000)
  assert.equal(parseBudget('4,3333').value, 43333)
  assert.equal(parseBudget('0.00001').ok, false)
})

test('usage periods include quiet days, preserve detail and support changing units', () => {
  const rows = [{ used: 100 }, { used: 0, calls: 0 }, { used: 6, calls: 2, hours: [{ hour: 10, used: 6 }] }]
  const week = usageSeries(rows, 2)
  assert.equal(week.total, 6)
  assert.equal(week.average, 3)
  assert.equal(week.peak, 6)
  assert.equal(week.days[0].hours, undefined)
  assert.deepEqual(week.days[1].hours, rows[2].hours)
  assert.equal(usageSeries(rows, 2, { read: r => r.calls }).total, 2)
  assert.equal(usageSeries([], 7).average, 0)
})
