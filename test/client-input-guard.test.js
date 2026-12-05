import { test } from 'node:test'
import assert from 'node:assert/strict'
import { REMOVAL_GUARD_MAX_MS, REMOVAL_GUARD_MS, isUseBlocked, shouldExpandOnFocus } from '../client/src/ui/input-guard.js'
import { joinSentences } from '../client/src/i18n/problems.js'
import { tc } from '../client/src/admin/format.js'

test('focus expands a chip only for keyboard navigation', () => {
  assert.equal(shouldExpandOnFocus({ modality: 'keyboard', focusVisible: true, programmatic: false }), true)
  // Chrome focuses a button on mouse press: no expansion, so × does not move under the pointer.
  assert.equal(shouldExpandOnFocus({ modality: 'pointer', focusVisible: false, programmatic: false }), false)
  assert.equal(shouldExpandOnFocus({ modality: 'pointer', focusVisible: true, programmatic: false }), false)
  assert.equal(shouldExpandOnFocus({ modality: 'keyboard', focusVisible: false, programmatic: false }), false)
  // Focus moved by code after a removal never expands, even after keyboard use.
  assert.equal(shouldExpandOnFocus({ modality: 'keyboard', focusVisible: true, programmatic: true }), false)
})

test('removal guard: touch, still mouse, moved mouse, keyboard, screen reader, and the cap', () => {
  const removedAt = 1000
  const at = ms => removedAt + ms
  // Touch / pen: time only (a still finger produces no move events).
  assert.equal(isUseBlocked({ now: at(100), removedAt, pointerType: 'touch', movedSince: false }), true)
  assert.equal(isUseBlocked({ now: at(REMOVAL_GUARD_MS), removedAt, pointerType: 'touch', movedSince: false }), false)
  assert.equal(isUseBlocked({ now: at(REMOVAL_GUARD_MS + 1), removedAt, pointerType: 'pen', movedSince: false }), false)
  // Mouse that has not moved: blocked past 400 ms, until the cap.
  assert.equal(isUseBlocked({ now: at(100), removedAt, pointerType: 'mouse', movedSince: false }), true)
  assert.equal(isUseBlocked({ now: at(1000), removedAt, pointerType: 'mouse', movedSince: false }), true)
  // Mouse that moved: free after 400 ms, still blocked before.
  assert.equal(isUseBlocked({ now: at(100), removedAt, pointerType: 'mouse', movedSince: true }), true)
  assert.equal(isUseBlocked({ now: at(REMOVAL_GUARD_MS + 1), removedAt, pointerType: 'mouse', movedSince: true }), false)
  // Keyboard and screen readers: no pointer press recorded on the entry, never blocked.
  assert.equal(isUseBlocked({ now: at(10), removedAt, pointerType: null, movedSince: false }), false)
  assert.equal(isUseBlocked({ now: at(10), removedAt, pointerType: undefined, movedSince: false }), false)
  // Cap: nothing stays unclickable.
  assert.equal(isUseBlocked({ now: at(REMOVAL_GUARD_MAX_MS), removedAt, pointerType: 'mouse', movedSince: false }), false)
  assert.equal(isUseBlocked({ now: at(REMOVAL_GUARD_MAX_MS + 5000), removedAt, pointerType: 'mouse', movedSince: false }), false)
  assert.equal(isUseBlocked({ now: 5, removedAt: null, pointerType: 'mouse', movedSince: false }), false)
})

test('joined problem sentences keep one capital at the start (ASCII separators only)', () => {
  assert.equal(joinSentences(['No model', 'The sandbox is off', 'DSH is old'], '; '), 'No model; the sandbox is off; DSH is old')
  assert.equal(joinSentences(['甲', '乙'], '；'), '甲；乙')
})

test('tc picks the singular key only for 1 and only when it exists', () => {
  const dict = { 'x': '{count} items', 'x.one': '{count} item', 'y': '{count} 个' }
  const t = (k, p) => (dict[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => p?.[n])
  assert.equal(tc(t, 'x', 1), '1 item')
  assert.equal(tc(t, 'x', 2), '2 items')
  assert.equal(tc(t, 'y', 1), '1 个')
})
