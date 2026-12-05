import { test } from 'node:test'
import assert from 'node:assert/strict'
import { INTENSITY_KEYS, PRESETS, applyLocalPatch, displayIntensity, matchPreset } from '../client/src/admin/presets.js'
import {
  NUMBER_FIELDS, dateInputToEpoch, formatArgv, invalidEnvNames, invalidPaths, isAbsolutePath, modelKey, newScriptId,
  parseArgv, parseList, parseModelRef, parseNumberField, parseTools, sameModel,
} from '../client/src/admin/validate.js'
import { formatTokens, niceMax, usageBars, usageRatio } from '../client/src/admin/usage-chart.js'
import { moveAcross, moveWithin, queueScopes } from '../client/src/admin/queue-ops.js'
import { formatRelative, shortDay, todayInputValue } from '../client/src/admin/format.js'

test('presets match the CONTRACT table', () => {
  assert.deepEqual(INTENSITY_KEYS, ['scriptIntervalMin', 'quietWakeHours', 'conversationWakeHours', 'feedbackWakeHours', 'discoveryIntervalDays', 'budgetDaily'])
  assert.deepEqual(Object.values(PRESETS.frugal), [120, 12, 12, 12, 7, 120])
  assert.deepEqual(Object.values(PRESETS.balanced), [60, 6, 6, 6, 3, 300])
  assert.deepEqual(Object.values(PRESETS.active), [30, 3, 2, 2, 1, 800])
})

test('matchPreset and displayIntensity', () => {
  assert.equal(matchPreset({ ...PRESETS.active }), 'active')
  assert.equal(matchPreset({ ...PRESETS.active, budgetDaily: 801 }), 'custom')
  assert.equal(displayIntensity({ intensity: 'balanced', ...PRESETS.balanced }), 'balanced')
  assert.equal(displayIntensity({ intensity: 'custom', ...PRESETS.balanced }), 'custom')
  // A stored preset whose values drifted is shown as custom.
  assert.equal(displayIntensity({ intensity: 'balanced', ...PRESETS.balanced, quietWakeHours: 7 }), 'custom')
  // Missing intensity is inferred.
  assert.equal(displayIntensity({ ...PRESETS.frugal }), 'frugal')
})

test('applyLocalPatch follows the Host update rule', () => {
  const base = { intensity: 'balanced', ...PRESETS.balanced, maxItems: 3 }
  const toActive = applyLocalPatch(base, { intensity: 'active', budgetDaily: 5 })
  assert.equal(toActive.intensity, 'active')
  assert.equal(toActive.budgetDaily, 800, 'preset values win over keys in the same patch')
  const custom = applyLocalPatch(base, { quietWakeHours: 4 })
  assert.equal(custom.intensity, 'custom')
  assert.equal(custom.quietWakeHours, 4)
  const other = applyLocalPatch(base, { maxItems: 2 })
  assert.equal(other.intensity, 'balanced', 'keys outside the six leave the level alone')
})

test('parseNumberField validates numbers, integers and ranges', () => {
  assert.deepEqual(parseNumberField('budgetDaily', ' 300 '), { ok: true, value: 300 })
  assert.deepEqual(parseNumberField('budgetDaily', '1,200'), { ok: true, value: 1200 })
  assert.equal(parseNumberField('budgetDaily', 'abc').error, 'not-number')
  assert.equal(parseNumberField('budgetDaily', '').error, 'not-number')
  assert.equal(parseNumberField('budgetDaily', '1.5').error, 'not-integer')
  assert.equal(parseNumberField('maxItems', '4').error, 'range')
  assert.equal(parseNumberField('discoveryIntervalDays', '0').ok, true)
  for (const [key, spec] of Object.entries(NUMBER_FIELDS)) {
    assert.ok(spec.min <= spec.max, key)
    assert.equal(parseNumberField(key, String(spec.min)).ok, true, key)
    assert.equal(parseNumberField(key, String(spec.max + 1)).ok, false, key)
  }
})

test('preset values are inside the UI ranges', () => {
  for (const preset of Object.values(PRESETS)) {
    for (const key of INTENSITY_KEYS) assert.equal(parseNumberField(key, String(preset[key])).ok, true, key)
  }
})

test('list, tools and argv parsing', () => {
  assert.deepEqual(parseList(' a\nb, c\n\na '), ['a', 'b', 'c'])
  assert.equal(parseTools('  \n '), null)
  assert.deepEqual(parseTools('bash\nweb_fetch'), ['bash', 'web_fetch'])
  assert.deepEqual(parseArgv('node\n scripts/a b.mjs \n\n--flag'), ['node', 'scripts/a b.mjs', '--flag'])
  assert.equal(formatArgv(['node', 'x']), 'node\nx')
  assert.deepEqual(invalidEnvNames(['GH_TOKEN', '1BAD', 'ok_2', 'has-dash']), ['1BAD', 'has-dash'])
  assert.ok(isAbsolutePath('/tmp/x') && isAbsolutePath('C:\\Users') && isAbsolutePath('\\\\server\\share'))
  assert.deepEqual(invalidPaths(['/ok', 'rel/path', '~/x']), ['rel/path', '~/x'])
})

test('model refs', () => {
  assert.deepEqual(parseModelRef('', ' '), { ok: true, value: null })
  assert.deepEqual(parseModelRef(' ds ', 'chat'), { ok: true, value: { provider: 'ds', model: 'chat' } })
  assert.equal(parseModelRef('ds', '').ok, false)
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
  assert.equal(formatTokens(950), '950')
  assert.equal(formatTokens(1250), '1.3k')
  assert.equal(formatTokens(34_000), '34k')
  assert.equal(formatTokens(1_500_000), '1.5M')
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

import { presetChanges } from '../client/src/admin/presets.js'

test('presetChanges lists only the values a level would overwrite', () => {
  const cfg = { ...PRESETS.balanced, quietWakeHours: 9, budgetDaily: 500 }
  assert.deepEqual(presetChanges(cfg, 'balanced'), [
    { key: 'quietWakeHours', from: 9, to: 6 },
    { key: 'budgetDaily', from: 500, to: 300 },
  ])
  assert.equal(presetChanges(cfg, 'active').length, 6)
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

test('script timeout is capped at 600 seconds', () => {
  assert.equal(parseNumberField('timeoutSec', '600').ok, true)
  assert.equal(parseNumberField('timeoutSec', '601').error, 'range')
})

test('knownText falls back for keys a newer host introduced', () => {
  const t = key => ({ 'turn.user': 'You' }[key] ?? key)
  assert.equal(knownText(t, 'turn.user', 'x'), 'You')
  assert.equal(knownText(t, 'turn.something-new', 'something-new'), 'something-new')
})
