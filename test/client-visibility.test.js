import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dockMode, hintBelowItems, isDraftEmpty } from '../client/src/dock/visibility.js'

const base = { subagent: false, phase: 'plain', draftEmpty: true, blank: false, status: 'ready', state: 'ok', itemCount: 2 }

test('ok state: blank session stacks, started session uses a row', () => {
  assert.equal(dockMode({ ...base, blank: true }), 'stack')
  assert.equal(dockMode(base), 'row')
})

test('hidden in subagent panes, for any state', () => {
  assert.equal(dockMode({ ...base, subagent: true }), 'hidden')
  assert.equal(dockMode({ ...base, subagent: true, blank: true, state: 'unconfigured' }), 'hidden')
})

test('hidden while the draft has content, both layouts and the hint', () => {
  assert.equal(dockMode({ ...base, draftEmpty: false }), 'hidden')
  assert.equal(dockMode({ ...base, draftEmpty: false, blank: true }), 'hidden')
  assert.equal(dockMode({ ...base, draftEmpty: false, blank: true, state: 'error' }), 'hidden')
})

test('hidden while the composer is not plain', () => {
  for (const phase of ['adjudicating', 'claimed', 'submitting', 'sending']) {
    assert.equal(dockMode({ ...base, phase }), 'hidden')
    assert.equal(dockMode({ ...base, phase, blank: true }), 'hidden')
  }
})

test('unconfigured / error without items: hint alone, only on the new-conversation page', () => {
  for (const state of ['unconfigured', 'error']) {
    assert.equal(dockMode({ ...base, state, blank: true, itemCount: 0 }), 'hint')
    assert.equal(dockMode({ ...base, state, blank: false, itemCount: 0 }), 'hidden')
    assert.equal(hintBelowItems({ blank: true, state, itemCount: 0 }), false, 'no second hint')
  }
})

test('unconfigured / error with items: items show (REVISION-3 §9), hint below only on the new-conversation page', () => {
  for (const state of ['unconfigured', 'error']) {
    assert.equal(dockMode({ ...base, state, blank: true, itemCount: 2 }), 'stack')
    assert.equal(dockMode({ ...base, state, blank: false, itemCount: 2 }), 'row')
    assert.equal(hintBelowItems({ blank: true, state, itemCount: 2 }), true)
    assert.equal(hintBelowItems({ blank: false, state, itemCount: 2 }), false)
  }
})

test('ok: items without any hint', () => {
  assert.equal(dockMode({ ...base, state: 'ok', blank: true, itemCount: 1 }), 'stack')
  assert.equal(hintBelowItems({ blank: true, state: 'ok', itemCount: 1 }), false)
})

test('disabled shows nothing, even with items', () => {
  assert.equal(dockMode({ ...base, state: 'disabled', blank: true }), 'hidden')
  assert.equal(dockMode({ ...base, state: 'disabled', blank: false, itemCount: 3 }), 'hidden')
  assert.equal(hintBelowItems({ blank: true, state: 'disabled', itemCount: 3 }), false)
})

test('nothing before data arrives, on fetch errors, or with no items', () => {
  assert.equal(dockMode({ ...base, status: 'loading', state: null }), 'hidden')
  assert.equal(dockMode({ ...base, status: 'error', state: null, blank: true }), 'hidden')
  assert.equal(dockMode({ ...base, itemCount: 0, blank: true }), 'hidden')
})

test('isDraftEmpty ignores whitespace but not attachments', () => {
  assert.equal(isDraftEmpty({ draft: '  \n ', attachmentIds: [] }), true)
  assert.equal(isDraftEmpty({ draft: 'x', attachmentIds: [] }), false)
  assert.equal(isDraftEmpty({ draft: '', attachmentIds: ['a'] }), false)
  assert.equal(isDraftEmpty(undefined), true)
})
