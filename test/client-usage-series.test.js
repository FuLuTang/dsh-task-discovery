import { test } from 'node:test'
import assert from 'node:assert/strict'
import { usageSeries, usageLayers } from '../client/src/admin/usage-chart.js'
import { recordUsage, usageReport } from '../host/core/budget.js'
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

test('每日和小时共用份量口径，读缓存折算，写缓存计入新输入', () => {
  const now = Date.UTC(2027, 0, 2, 8)
  const usage = recordUsage({}, { inputTokens: 7, outputTokens: 3, cacheReadTokens: 41, cacheWriteTokens: 2 }, now, 0)
  const day = usageReport(usage, 100, now, 0).days.at(-1)
  for (const row of [day, day.hours.find(h => h.hour === 8)]) {
    assert.deepEqual(usageLayers(row), [
      { key: 'output', tokens: 3, units: 15 }, { key: 'cache', tokens: 41, units: 2.05 }, { key: 'input', tokens: 9, units: 9.5 },
    ])
    assert.equal(usageLayers(row).reduce((sum, layer) => sum + layer.units, 0), row.used)
  }
  assert.deepEqual(usageLayers({ used: 123 }), [{ key: 'total', units: 123 }])
  assert.deepEqual(usageLayers({ used: 123, outputTokens: 3 }), [{ key: 'total', units: 123 }])
})
