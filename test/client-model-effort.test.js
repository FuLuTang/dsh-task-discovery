import { test } from 'node:test'
import assert from 'node:assert/strict'
import { modelChoice, modelPairKey, modelKey } from '../client/src/admin/validate.js'
import { effortOptions } from '../client/src/i18n/effort.js'
import { describeProblems } from '../client/src/i18n/problems.js'
import zh from '../client/src/i18n/zh.js'

const t = (key, params) => (zh[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => params[name])

test('a saved unsupported effort remains visible and clearable even without any available levels', () => {
  for (const available of [['low'], [], undefined]) {
    const options = effortOptions(t, available, 'high')
    assert.deepEqual(options.at(-1), { value: 'high', label: '高 · 不可用', disabled: true })
    assert.deepEqual(options[0], { value: '', label: '默认' })
    const pair = { provider: 'p', model: 'm' }
    assert.deepEqual(modelChoice({ ...pair, reasoningEfforts: available }, options[0].value, true), pair)
  }
  assert.deepEqual(effortOptions(t, [], undefined), [])
  assert.equal(effortOptions(t, ['high'], 'high').length, 2)
  assert.equal(effortOptions(t, ['special'], 'Special').at(-1).label, 'Special · 不可用')
})

test('banner preserves distinct unsupported levels alongside a missing model', () => {
  const problems = [undefined, 'high', 'Special', 'high'].map(reasoningEffort => ({ code: 'model-unavailable', reasoningEffort }))
  const text = describeProblems(problems, t)
  assert.ok(text.includes(zh['problem.model-unavailable']))
  assert.equal(text.match(/「高」/g)?.length, 1)
  assert.ok(text.includes('「Special」'))
})

test('model picker keeps only an explicitly supported effort and never saves catalogue metadata', () => {
  const pair = { provider: 'p', model: 'm' }
  const entry = { ...pair, label: 'M', reasoningEfforts: ['high', 'Special'] }
  assert.deepEqual(modelChoice(entry, 'Special', true), { ...pair, reasoningEffort: 'Special' })
  for (const id of ['', undefined, 'special', 'low']) assert.deepEqual(modelChoice(entry, id, true), pair)
  assert.deepEqual(modelChoice(entry, 'high', false), pair)
  assert.deepEqual(modelChoice(pair, 'high', true), pair)
  assert.equal(modelChoice(null, 'high', true), null)
  const next = modelChoice(entry, 'high', true)
  assert.equal(modelPairKey(next), modelPairKey(pair))
  assert.notEqual(modelKey(next), modelKey(pair))
})
