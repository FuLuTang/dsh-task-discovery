import { test } from 'node:test'
import assert from 'node:assert/strict'
import { modalKeyDown, restoreModalFocus } from '../client/src/admin/controls/modal-focus.js'

function key(key, currentTarget, shiftKey = false) {
  return { key, currentTarget, shiftKey, preventDefault() { this.defaultPrevented = true }, stopPropagation() { this.stopped = true } }
}

test('Escape leaves a consumed draft or composition alone and dismisses only the inner frame', () => {
  const calls = []
  for (const flags of [{ defaultPrevented: true }, { nativeEvent: { isComposing: true } }]) {
    modalKeyDown({ ...key('Escape'), ...flags }, () => calls.push('draft'))
  }
  const escape = key('Escape')
  modalKeyDown(escape, () => calls.push('inner'))
  assert.ok(escape.stopped && escape.defaultPrevented)
  modalKeyDown(escape, () => calls.push('outer'))
  assert.deepEqual(calls, ['inner'])
})

test('Tab wraps both ways, rechecking disabled and hidden controls on each press', () => {
  const doc = { defaultView: { getComputedStyle: () => ({ visibility: 'visible' }) } }
  const button = () => ({ tabIndex: 0, matches() { return this.disabled }, closest: () => null,
    getClientRects() { return this.hidden ? [] : [1] }, focus() { doc.activeElement = this } })
  const [first, middle, last] = [button(), button(), button()]
  const frame = { ...button(), ownerDocument: doc, querySelectorAll: () => [first, middle, last] }
  const tab = shift => modalKeyDown(key('Tab', frame, shift), assert.fail)
  first.focus()
  tab(true)
  assert.equal(doc.activeElement, last)
  tab(false)
  assert.equal(doc.activeElement, first)
  last.disabled = true
  tab(true)
  assert.equal(doc.activeElement, middle)
  middle.hidden = first.hidden = true
  tab(false)
  assert.equal(doc.activeElement, frame)
})

test('restore once to the live fallback, not a deleted opener or a newly active dialog', () => {
  const doc = { body: {} }
  const root = { ownerDocument: doc, isConnected: true }
  let count = 0
  const card = { isConnected: false, focus: assert.fail }
  const fallback = { isConnected: true, focus() { count++; doc.activeElement = this } }
  restoreModalFocus(root, () => fallback)
  root.isConnected = false
  restoreModalFocus(root, () => card)
  doc.activeElement = {}
  restoreModalFocus(root, () => fallback)
  assert.equal(count, 0)
  doc.activeElement = doc.body
  for (let i = 0; i < 2; i++) restoreModalFocus(root, () => fallback)
  assert.equal(count, 1)
})
