import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createLongPress, foldsTouchExpansion } from '../client/src/ui/long-press.js'

function fakeTimers() {
  let now = 0
  const timers = new Map()
  let next = 1
  return {
    setTimer: (fn, ms) => { const id = next++; timers.set(id, { fn, at: now + ms }); return id },
    clearTimer: id => timers.delete(id),
    advance(ms) {
      now += ms
      for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn() }
    },
  }
}

test('pointerdown → hold → pointerup → click: expands once, the click does not fill', () => {
  const clock = fakeTimers()
  let fired = 0
  const lp = createLongPress({ delayMs: 500, slopPx: 10, onLongPress: () => { fired += 1 }, ...clock })
  lp.down(50, 10)
  clock.advance(499)
  assert.equal(fired, 0)
  clock.advance(1)
  assert.equal(fired, 1, 'long press fires at 500ms')
  lp.up()
  assert.equal(lp.shouldPreventContextMenu(), true, 'native callout suppressed')
  assert.equal(lp.consumeClick(), true, 'the release click is swallowed (no fill)')
  assert.equal(lp.consumeClick(), false, 'only once')
  assert.equal(fired, 1)
})

test('a short tap or a moving finger is not a long press', () => {
  const clock = fakeTimers()
  let fired = 0
  const lp = createLongPress({ delayMs: 500, slopPx: 10, onLongPress: () => { fired += 1 }, ...clock })
  lp.down(0, 0)
  clock.advance(200)
  lp.up()
  clock.advance(1000)
  assert.equal(fired, 0)
  assert.equal(lp.consumeClick(), false, 'a tap still fills')
  lp.down(0, 0)
  lp.move(4, 3)
  lp.move(12, 0)
  clock.advance(1000)
  assert.equal(fired, 0, 'scrolling finger cancels')
  lp.down(0, 0)
  clock.advance(100)
  lp.up() // pointercancel goes the same way
  clock.advance(1000)
  assert.equal(fired, 0)
})

test('the touch expansion survives its own release; folds on a new press elsewhere', () => {
  // Release events (pointerup / click / contextmenu) are not presses: nothing folds.
  assert.equal(foldsTouchExpansion({ expandedId: 'e1', pressedChipId: 'e1', inCard: false }), false, 'pressing the same chip again')
  assert.equal(foldsTouchExpansion({ expandedId: 'e1', pressedChipId: null, inCard: true }), false, 'pressing inside the detail card (links, scrolling)')
  assert.equal(foldsTouchExpansion({ expandedId: 'e1', pressedChipId: 'e2', inCard: false }), true, 'another chip (also the start of a new long press)')
  assert.equal(foldsTouchExpansion({ expandedId: 'e1', pressedChipId: null, inCard: false }), true, 'the page')
  assert.equal(foldsTouchExpansion({ expandedId: null, pressedChipId: 'e2', inCard: false }), false)
})

import { isLongTouch } from '../client/src/ui/long-press.js'

test('Android: contextmenu at 450ms completes the long press; the following pointercancel does not undo it', () => {
  const clock = fakeTimers()
  let fired = 0
  const lp = createLongPress({ delayMs: 500, slopPx: 10, onLongPress: () => { fired += 1 }, ...clock })
  lp.down(10, 10)
  clock.advance(450)
  assert.equal(lp.contextMenu(), true, 'the native menu is prevented')
  assert.equal(fired, 1, 'long press completed early')
  lp.up() // pointercancel
  clock.advance(1000)
  assert.equal(fired, 1, 'the old timer does not fire again')
  assert.equal(lp.consumeClick(), true, 'the click after release is swallowed (no fill)')
})

test('contextmenu outside a touch press (mouse right-click) is left alone', () => {
  const clock = fakeTimers()
  let fired = 0
  const lp = createLongPress({ delayMs: 500, slopPx: 10, onLongPress: () => { fired += 1 }, ...clock })
  assert.equal(lp.contextMenu(), false)
  assert.equal(fired, 0)
})

test('a touch held on an inline link does not open it; a tap or a mouse click does', () => {
  assert.equal(isLongTouch({ type: 'touch', at: 0 }, 600, 500), true)
  assert.equal(isLongTouch({ type: 'touch', at: 0 }, 200, 500), false)
  assert.equal(isLongTouch({ type: 'mouse', at: 0 }, 900, 500), false)
  assert.equal(isLongTouch(null, 900, 500), false)
})
