import test from 'node:test'
import assert from 'node:assert/strict'
import { belongsTo, ownedLayer, watchLayer } from '../client/src/ui/overlay.js'
import { consumePress, focusVisible } from '../client/src/ui/input-guard.js'
import { motionStyle, prefersReducedMotion } from '../client/src/ui/motion.js'
import { PRESENCE_MS } from '../client/src/dock/presence.js'
import { LEAVE_MS, ENTER_MS } from '../client/src/dock/stack-motion.js'
import { stripLayout } from '../client/src/dock/row-layout.js'
import { layoutBox, localX } from '../client/src/ui/layout-box.js'

test('layout pixels include borders once and invert ancestor zoom for hit testing', t => {
  const style = { width: '120.5px', height: '28px', paddingLeft: '8px', borderLeftWidth: '1px' }
  assert.equal(layoutBox(null, style).width, 129.5)
  style.boxSizing = 'border-box'
  assert.equal(layoutBox(null, style).contentWidth, 111.5)
  const old = globalThis.getComputedStyle
  t.after(() => { if (old) globalThis.getComputedStyle = old; else delete globalThis.getComputedStyle })
  globalThis.getComputedStyle = () => style
  assert.equal(localX(null, 130.5, { width: 241, left: 10 }), 60.25)
})

test('one visible prefix spends spare space before borrowing, respecting the toggle and locked offset', () => {
  const input = { plan: { widths: [300, 240] }, natural: { naturals: [300, 340, 400], minWidth: 200, actions: [27, 27, 27] },
    available: 636, gap: 6, offset: 10, index: 1, dismissSpace: 20, toggle: 54 }
  assert.deepEqual(stripLayout(input), { widths: [200, 360], edge: 626, active: 1 })
  assert.equal(stripLayout({ ...input, x: 550 }), null)
  assert.deepEqual(stripLayout({ ...input, index: 2 }).widths, [300, 240])
  assert.deepEqual(stripLayout({ ...input, index: 2, stacked: true, toggle: 34 }).widths, [460, 460, 420])
  assert.deepEqual(input.plan.widths, [300, 240])
})

test('only an owned portal counts as inside; Escape dismisses one layer and cleanup detaches both listeners', () => {
  const listeners = { keydown: new Set(), pointerdown: new Set() }
  const doc = {
    addEventListener: (type, cb) => listeners[type].add(cb),
    removeEventListener: (type, cb) => listeners[type].delete(cb),
  }
  const anchor = { contains: target => target === anchor }
  const row = { ownerDocument: doc, contains: target => target === anchor }
  const card = { ownerDocument: doc, contains: target => target === card }
  const calls = []
  const parent = watchLayer(row, { outside: () => calls.push('out'), escape: () => calls.push('fold') })
  const child = watchLayer(card, { anchor, outside: () => calls.push('away'), escape: () => calls.push('close') })
  assert.equal(ownedLayer(row), card)
  assert.equal(belongsTo(row, {}), false)
  const escape = () => {
    const e = { key: 'Escape', preventDefault() { this.defaultPrevented = true }, stopPropagation() {} }
    for (const fn of listeners.keydown) fn(e)
  }
  for (const fn of listeners.pointerdown) fn({ target: card })
  escape()
  assert.deepEqual(calls, ['close'])
  child()
  escape()
  for (const fn of listeners.pointerdown) fn({ target: card })
  assert.deepEqual(calls, ['close', 'fold', 'out'])
  parent()
  assert.equal(listeners.keydown.size + listeners.pointerdown.size, 0)
})

test('dock and portal styles share removal clocks, not width duration', () => {
  for (const ms of [PRESENCE_MS, ENTER_MS, LEAVE_MS]) assert.equal(motionStyle['--tdx-row-duration'], `${ms}ms`)
  assert.equal(motionStyle['--tdx-width-duration'], '160ms')
})

test('motion query tolerates missing media API and reads current preference', t => {
  const old = globalThis.matchMedia
  t.after(() => { if (old) globalThis.matchMedia = old; else delete globalThis.matchMedia })
  delete globalThis.matchMedia
  assert.equal(prefersReducedMotion(), false)
  let matches = true
  globalThis.matchMedia = () => ({ matches })
  assert.equal(prefersReducedMotion(), true)
  matches = false
  assert.equal(prefersReducedMotion(), false)
})

test('unsupported focus-visible allows tips but not layout expansion', () => {
  const el = { matches() { throw new Error('unsupported') } }
  assert.equal(focusVisible(el), true)
  assert.equal(focusVisible(el, false), false)
  assert.equal(focusVisible({ matches: () => false }), false)
})

test('body and dismiss presses expire independently and are consumed only once', () => {
  const body = { current: { type: 'touch', at: 1 } }, dismiss = { current: { type: 'pen', at: 0 } }
  assert.equal(consumePress(body, 2000), 'touch')
  assert.equal(consumePress(body, 2000), null)
  assert.equal(consumePress(dismiss, 2000), null)
  assert.equal(dismiss.current, null)
})
