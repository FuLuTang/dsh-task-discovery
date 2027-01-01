import test from 'node:test'
import assert from 'node:assert/strict'
import { focusAfterReason, reasons, sendReason } from '../client/src/dock/feedback.js'
import zh from '../client/src/i18n/zh.js'

test('reason choice resumes at the next visible suggestion or composer, never for pointer clicks', () => {
  const calls = []
  const composer = () => calls.push('composer')
  const dock = { querySelectorAll: () => ['first', 'next'].map(id => ({ focus: options => calls.push([id, options]) })) }
  focusAfterReason(1, dock, 1, composer)
  focusAfterReason(1, null, 0, composer)
  assert.deepEqual(calls, [])
  focusAfterReason(0, dock, 1, composer)
  focusAfterReason(0, dock, 2, composer)
  focusAfterReason(0, null, 0, composer)
  assert.deepEqual(calls, [['next', { preventScroll: true }], 'composer', 'composer'])
})

test('only four reasons post, after acceptance; skip, preview and failures stay local', async () => {
  assert.deepEqual(reasons, ['done', 'not_important', 'irrelevant', 'incorrect'])
  const calls = [], request = (...args) => calls.push(args)
  const feedback = { id: 'a/b', accepted: true }
  for (const reason of ['skip', 'bad_timing', 'outdated', 'timing']) await sendReason(feedback, reason, request)
  await sendReason({ ...feedback, sample: true }, 'done', request)
  await sendReason({ ...feedback, accepted: false }, 'incorrect', request)
  let accept
  const pending = sendReason({ ...feedback, accepted: new Promise(resolve => { accept = resolve }) }, 'not_important', request)
  assert.deepEqual(calls, [])
  accept(true)
  await pending
  assert.deepEqual(calls, [['POST', 'items/a%2Fb/reason', { body: { reason: 'not_important' } }]])
})

test('activity preference and current activity use distinct labels', () => {
  assert.deepEqual(['settings.intensity.label', 'intensity.frugal', 'intensity.balanced', 'intensity.active', 'pace.current'].map(k => zh[k]),
    ['勤快偏好', '节约', '适中', '勤快', '当前勤快度'])
})
