import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXTRA_PRESETS, INTENSITY_EXTRA_KEYS, INTENSITY_KEYS, PRESETS, presetChanges } from '../client/src/admin/presets.js'
import { INTENSITY_EXTRA_KEYS as HOST_EXTRA_KEYS, INTENSITY_EXTRA_PRESETS as HOST_EXTRA_PRESETS, INTENSITY_KEYS as HOST_INTENSITY_KEYS, INTENSITY_PRESETS as HOST_PRESETS } from '../host/core/config-schema.js'
import {
  NUMBER_UNITS, dateInputToEpoch, formatArgv, modelKey, newScriptId,
  parseArgv, parseList, parseNumberField, sameModel,
} from '../client/src/admin/validate.js'
import { niceMax, usageBars, usageRatio } from '../client/src/admin/usage-chart.js'
import { moveAcross, moveWithin, queueScopes } from '../client/src/admin/queue-ops.js'
import { compactUnits, formatDateTime, formatRelative, shortDay, todayInputValue } from '../client/src/admin/format.js'
import { localeTag, localYmd } from '../client/src/i18n/locale.js'
import { formatShortDate } from '../client/src/i18n/index.js'

test('calendar labels keep the local day across New Year, even on locale fallback', () => {
  const end = new Date(2026, 11, 31, 23, 59).getTime()
  const start = end + 60_000
  assert.equal(localeTag('zh'), 'zh-CN')
  assert.equal(localeTag(''), 'en')
  assert.equal(localYmd(start), '2027-01-01')
  assert.equal(todayInputValue(end), '2026-12-31')
  assert.equal(formatShortDate(end, 'bad_locale', start), '2026-12-31')
  assert.equal(formatShortDate(start, 'bad_locale', start), '01-01')
  assert.equal(formatDateTime(start, 'bad_locale'), '2027-01-01 00:00')
})

test('presets match the CONTRACT table and the Host', () => {
  assert.deepEqual(INTENSITY_KEYS, ['scriptIntervalMin', 'quietWakeHours', 'conversationWakeHours', 'feedbackWakeHours', 'discoveryIntervalDays'])
  assert.deepEqual(Object.values(PRESETS.frugal), [120, 12, 12, 12, 7])
  assert.deepEqual(Object.values(PRESETS.balanced), [60, 6, 6, 6, 3])
  assert.deepEqual(Object.values(PRESETS.active), [30, 3, 2, 2, 1])
  assert.deepEqual(INTENSITY_KEYS, HOST_INTENSITY_KEYS)
  assert.deepEqual(PRESETS, HOST_PRESETS)
  assert.deepEqual(INTENSITY_EXTRA_KEYS, HOST_EXTRA_KEYS)
  assert.deepEqual(EXTRA_PRESETS, HOST_EXTRA_PRESETS)
})

test('preset confirmation notices same-value manual edits for same-preset reset', () => {
  const config = { ...PRESETS.balanced, ...EXTRA_PRESETS.balanced, paceOverrides: ['scriptIntervalMin'] }
  assert.deepEqual(presetChanges(config, 'balanced'), [{ key: 'scriptIntervalMin', from: 60, to: 60 }])
  assert.deepEqual(presetChanges(config, 'active').map(row => row.key), ['scriptIntervalMin', 'quietWakeHours', 'conversationWakeHours', 'feedbackWakeHours', 'discoveryIntervalDays', 'investigationsPerDay'])
})

test('parseNumberField reads integers; the range is the Host\'s', () => {
  assert.deepEqual(parseNumberField(' 300 '), { ok: true, value: 300 })
  assert.deepEqual(parseNumberField('1,200'), { ok: true, value: 1200 })
  assert.equal(parseNumberField('abc').error, 'not-number')
  assert.equal(parseNumberField('').error, 'not-number')
  assert.equal(parseNumberField('1.5').error, 'not-integer')
  assert.equal(parseNumberField('4000').ok, true)
  for (const key of [...INTENSITY_KEYS, ...INTENSITY_EXTRA_KEYS]) assert.ok(NUMBER_UNITS[key], key)
})

test('list, tools and argv parsing', () => {
  assert.deepEqual(parseList(' a\nb, c\n\na '), ['a', 'b', 'c'])
  assert.deepEqual(parseArgv('node\n scripts/a b.mjs \n\n--flag'), ['node', 'scripts/a b.mjs', '--flag'])
  assert.equal(formatArgv(['node', 'x']), 'node\nx')
})

test('model refs', () => {
  assert.equal(modelKey(null), '')
  assert.notEqual(modelKey({ provider: 'a', model: 'b/c' }), modelKey({ provider: 'a/b', model: 'c' }))
  assert.ok(sameModel(null, null) && !sameModel(null, { provider: 'a', model: 'b' }))
})

test('dates and ids', () => {
  const ms = dateInputToEpoch('2026-12-01')
  const d = new Date(ms)
  assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()], [2026, 11, 1, 0])
  assert.equal(dateInputToEpoch('nope'), null)
  assert.match(newScriptId(() => 0.5), /^sc_[0-9a-z]{8}$/)
  assert.match(todayInputValue(Date.UTC(2026, 0, 5, 12)), /^2026-01-0[45]$/)
  assert.equal(shortDay('2026-12-04'), '12/4')
})

test('relative times', () => {
  const now = Date.UTC(2026, 11, 4, 12)
  assert.match(formatRelative(now - 5 * 60_000, now, 'en'), /5 minutes ago/)
  assert.match(formatRelative(now + 2 * 3_600_000, now, 'en'), /in 2 hours/)
  assert.match(formatRelative(now - 3 * 86_400_000, now, 'en'), /3 days ago/)
  assert.equal(formatRelative(null, now, 'en'), '')
  assert.notEqual(formatRelative(now - 30 * 86_400_000, now, 'en'), '')
})

test('usage chart scaling', () => {
  assert.equal(niceMax(0), 1)
  assert.equal(niceMax(7), 10)
  assert.equal(niceMax(1200), 2000)
  assert.equal(niceMax(4999), 5000)
  assert.equal(niceMax(5001), 10000)
  const days = [
    { date: 'a', calls: 1, inputTokens: 1000, outputTokens: 200, cacheReadTokens: 300 },
    { date: 'b', calls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 },
  ]
  const chart = usageBars(days, 100)
  assert.equal(chart.max, 2000)
  const [a, b] = chart.bars
  assert.deepEqual(a.segments.map(s => s.key), ['input', 'output', 'cache'])
  const total = a.segments.reduce((sum, s) => sum + s.h, 0)
  assert.ok(Math.abs(total - 1500 / 2000 * 100) < 1e-9)
  assert.ok(Math.abs(a.segments[0].y - (100 - 50)) < 1e-9, 'input sits at the bottom')
  assert.equal(b.segments.length, 0)
  assert.equal(usageBars([], 100).empty, true)
  assert.equal(compactUnits(950), '950')
  assert.equal(compactUnits(1250), '1.3k')
  assert.equal(compactUnits(34_000), '34k')
  assert.equal(compactUnits(1_500_000), '1.5M')
  assert.equal(compactUnits(1_500_000, 'fr'), '1,5M')
  assert.equal(compactUnits(12_400, 'de'), '12,4k')
  assert.equal(compactUnits(12_400, 'de', { axis: true }), '12k')
  assert.equal(compactUnits(128_000, 'ja', { axis: true }), '13万')
  assert.equal(usageRatio(150, 300), 0.5)
  assert.equal(usageRatio(400, 300), 1)
  assert.equal(usageRatio(1, 0), 1)
})

test('queue moves', () => {
  const ids = ['a', 'b', 'c']
  assert.deepEqual(moveWithin(ids, 0, 1), ['b', 'a', 'c'])
  assert.deepEqual(moveWithin(ids, 2, 0), ['c', 'a', 'b'])
  assert.equal(moveWithin(ids, 1, 1), ids)
  assert.equal(moveWithin(ids, 5, 0), ids)
  assert.deepEqual(moveWithin(ids, 0, 99), ['b', 'c', 'a'])
  assert.deepEqual(moveAcross(['x'], 'a', 6), { ok: true, eventIds: ['x', 'a'] })
  assert.deepEqual(moveAcross(['x', 'y'], 'a', 2), { ok: false, code: 'list-full' })
  assert.deepEqual(moveAcross(['a'], 'a', 6), { ok: false, code: 'same-list' })
})

test('queue scopes skip excluded and internal workspaces but keep orphan lists', () => {
  const queue = { global: [{ id: 'g' }], workspaces: { w1: [], w3: [{ id: 'o' }] } }
  const scopes = queueScopes(queue, [
    { id: 'w1', title: 'One', type: 'general', internal: false },
    { id: 'w2', title: 'Two', type: 'excluded', internal: false },
    { id: 'w4', title: 'Me', type: 'excluded', internal: true },
  ])
  assert.deepEqual(scopes.map(s => s.scope), ['global', 'w1', 'w3'])
  assert.equal(scopes[2].title, 'w3')
})

test('presetChanges lists only the values a level would overwrite', () => {
  const cfg = { ...PRESETS.balanced, ...EXTRA_PRESETS.balanced, quietWakeHours: 9, budgetUnits: 500 }
  assert.deepEqual(presetChanges(cfg, 'balanced'), [
    { key: 'quietWakeHours', from: 9, to: 6 },
  ])
  assert.deepEqual(presetChanges({ ...cfg, quietWakeHours: 6 }, 'balanced'), [])
  assert.equal(presetChanges(cfg, 'active').length, 6)
  assert.deepEqual(presetChanges(cfg, 'active').at(-1), { key: 'investigationsPerDay', from: 1, to: 2 })
  assert.deepEqual(presetChanges(cfg, 'custom'), [])
})

import { toolsFor, toolsMode } from '../client/src/admin/validate.js'
import { knownText } from '../client/src/admin/format.js'

test('tool whitelist keeps null, empty and listed apart', () => {
  assert.equal(toolsMode(null), 'all')
  assert.equal(toolsMode(undefined), 'all')
  assert.equal(toolsMode([]), 'plugin')
  assert.equal(toolsMode(['web_fetch']), 'list')
  assert.equal(toolsFor('all', 'x'), null)
  assert.deepEqual(toolsFor('plugin', 'x'), [])
  assert.deepEqual(toolsFor('list', 'web_fetch\nbash'), ['web_fetch', 'bash'])
})

test('knownText falls back for keys a newer host introduced', () => {
  const t = key => ({ 'turn.user': 'You' }[key] ?? key)
  assert.equal(knownText(t, 'turn.user', 'x'), 'You')
  assert.equal(knownText(t, 'turn.something-new', 'something-new'), 'something-new')
})
