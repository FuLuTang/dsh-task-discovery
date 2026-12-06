import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { hoverLeaveWatch, openDetailCard } from '../client/src/dock/hover-leave.js'

function fakeDoc() {
  const listeners = new Set()
  let card = { id: 'card' }
  return {
    listeners,
    setCard(v) { card = v },
    querySelector: sel => (sel === '.tdx-card:not(.tdx-tip)' ? card : null),
    addEventListener: (type, fn) => listeners.add(fn),
    removeEventListener: (type, fn) => listeners.delete(fn),
    move(target) { for (const fn of [...listeners]) fn({ target }) },
  }
}
const timers = () => { const t = { fn: null }; return { t, setTimer: fn => { t.fn = fn; return 1 }, clearTimer: () => { t.fn = null } } }

test('leaving towards the open card keeps the row; it collapses only once the card has closed and the pointer is elsewhere', () => {
  const doc = fakeDoc()
  const rowChild = { id: 'chip' }
  const row = { contains: el => el === rowChild }
  const { t, setTimer, clearTimer } = timers()
  let gone = 0
  hoverLeaveWatch({ row, card: () => openDetailCard(doc), onGone: () => { gone += 1 }, doc, setTimer, clearTimer })
  doc.move({ id: 'gap' })
  doc.move({ id: 'inside card' })
  assert.equal(gone, 0, 'card still open: nothing collapses while crossing the gap or moving in the card')
  doc.setCard(null)
  doc.move(rowChild)
  assert.equal(gone, 0, 'back over the row: the row handles it')
  doc.move({ id: 'elsewhere' })
  assert.equal(gone, 1, 'card closed and pointer elsewhere')
  doc.move({ id: 'elsewhere' })
  t.fn?.()
  assert.equal(gone, 1, 'once only; listeners and timer removed')
  assert.equal(doc.listeners.size, 0)
})

test('a card that closes while the pointer rests in the gap is noticed by polling', () => {
  const doc = fakeDoc()
  const { t, setTimer, clearTimer } = timers()
  let gone = 0
  hoverLeaveWatch({ row: { contains: () => false }, card: () => openDetailCard(doc), onGone: () => { gone += 1 }, doc, setTimer, clearTimer })
  t.fn()
  assert.equal(gone, 0)
  doc.setCard(null)
  t.fn()
  assert.equal(gone, 1)
})

test('stop() before the end cancels everything', () => {
  const doc = fakeDoc()
  const { t, setTimer, clearTimer } = timers()
  let gone = 0
  const w = hoverLeaveWatch({ row: null, card: () => null, onGone: () => { gone += 1 }, doc, setTimer, clearTimer })
  w.stop()
  doc.move({})
  assert.equal(gone, 0)
  assert.equal(t.fn, null)
})

test('RowStrip: moves inside the portaled card are not row moves; leaving with a card open starts the watch', async () => {
  const src = await readFile(new URL('../client/src/dock/RowStrip.jsx', import.meta.url), 'utf8')
  assert.match(src, /const onPointerMove = \(event\) => \{\n\s*\/\/[^\n]*\n\s*if \(!rowEl\.current\?\.contains\(event\.target\)\) return/)
  assert.match(src, /if \(!openDetailCard\(\)\) return finishLeave\(\)\n\s*leaveWatch\.current = hoverLeaveWatch\(/)
})
