import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  actionZone, hoverStep, inDeadZone, leftEdges,
} from '../client/src/dock/row-layout.js'
import { measuredStrip } from './dock-layout-fixture.js'

test('hoverStep: touching ↗ / × blocks expansion of that entry until the pointer leaves it', () => {
  let r = hoverStep(null, { index: 0, onAction: true, shownIndex: -1 })
  assert.equal(r.decision, 'none')
  r = hoverStep(r.state, { index: 0, onAction: false, shownIndex: -1 })
  assert.equal(r.decision, 'none', 'sliding from × onto the body does not expand')
  assert.equal(r.changedEntry, false)
  r = hoverStep(r.state, { index: 1, onAction: false, shownIndex: -1 })
  assert.equal(r.decision, 'expand', 'another entry starts fresh')
  assert.equal(r.changedEntry, true)
  r = hoverStep(r.state, { index: null, onAction: false, shownIndex: -1 })
  assert.equal(r.state, null)
  r = hoverStep(r.state, { index: 0, onAction: false, shownIndex: -1 })
  assert.equal(r.decision, 'expand', 'after leaving, the entry may expand again')
  assert.equal(hoverStep(r.state, { index: 0, onAction: false, shownIndex: 0 }).decision, 'none')
})

test('dead zone covers the pre-expansion buttons of that entry only', () => {
  const zone = actionZone([200, 150, 150], 6, 0, 40)
  assert.deepEqual(zone, { index: 0, start: 160, end: 200 })
  assert.equal(inDeadZone(zone, 0, 170), true)
  assert.equal(inDeadZone(zone, 0, 150), false)
  assert.equal(inDeadZone(zone, 1, 170), false)
  assert.equal(inDeadZone(null, 0, 170), false)
})

// --- Randomized simulation of the strip's pointer handling (mirrors RowStrip.onPointerMove) ---

function targetAt(widths, gap, actionWidths, x) {
  const lefts = leftEdges(widths, gap)
  for (let i = 0; i < widths.length; i += 1) {
    if (x >= lefts[i] && x < lefts[i] + widths[i]) {
      return { index: i, part: x >= lefts[i] + widths[i] - actionWidths[i] ? 'action' : 'body' }
    }
  }
  return null
}

function simulate({ input, start, moves, entryFromOutside = false }) {
  const { gap, actionWidths } = input
  const { plan, layout } = measuredStrip(input)
  const base = plan.widths
  let widths = base
  let shown = -1
  let hover = null
  let dead = null
  let x = start
  const step = () => {
    const tgt = targetAt(widths, gap, actionWidths, x)
    const r = hoverStep(hover, { index: tgt ? tgt.index : null, onAction: tgt?.part === 'action', shownIndex: shown })
    if (r.changedEntry) dead = null
    hover = r.state
    if (r.decision === 'expand') {
      const next = layout(tgt.index, x)?.widths
      if (next) {
        dead = actionZone(widths, gap, tgt.index, actionWidths[tgt.index])
        widths = next
        shown = tgt.index
      }
    }
  }
  if (!entryFromOutside) step()
  for (const dx of moves) {
    x += dx
    step()
  }
  if (entryFromOutside) step()
  const tgt = targetAt(widths, gap, actionWidths, x)
  let outcome = 'none'
  if (tgt?.part === 'action') outcome = 'dismiss'
  else if (tgt) outcome = inDeadZone(dead, tgt.index, x) ? 'ignored' : 'use'
  return { outcome, x, base, widths }
}

function randomRow(rand) {
  const count = 2 + Math.floor(rand() * 2)
  const naturals = Array.from({ length: count }, () => 120 + Math.floor(rand() * 380))
  const minWidth = naturals.map(() => 100 + Math.floor(rand() * 30))
  const actionWidths = naturals.map(() => 26 + Math.floor(rand() * 24))
  const available = 300 + Math.floor(rand() * 700)
  return { naturals, minWidth, available, gap: 6, actionWidths }
}

test('from × with small moves, a click never fills unless the original layout had a body there (randomized)', () => {
  let seed = 31
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
  let cases = 0
  for (let round = 0; round < 600; round += 1) {
    const input = randomRow(rand)
    const { plan: base } = measuredStrip(input)
    if (base.fits) continue
    const lefts = leftEdges(base.widths, input.gap)
    for (let i = 0; i < base.widths.length - 1; i += 1) { // non-rightmost entries
      const zoneStart = lefts[i] + base.widths[i] - input.actionWidths[i]
      const start = zoneStart + Math.floor(rand() * input.actionWidths[i])
      const moves = Array.from({ length: 1 + Math.floor(rand() * 6) }, () => -(1 + Math.floor(rand() * 8)))
      const res = simulate({ input, start, moves })
      cases += 1
      // The layout must not have changed under the pointer: nothing expanded.
      assert.deepEqual(res.widths, res.base, 'no expansion after touching ×')
      if (res.outcome === 'use') {
        const original = targetAt(res.base, input.gap, input.actionWidths, res.x)
        assert.equal(original?.part, 'body', `a fill must be a body click in the original layout too (x=${res.x})`)
      }
      // Still within the original × zone: always a dismiss, never a fill.
      if (res.x >= zoneStart) assert.equal(res.outcome, 'dismiss')
    }
  }
  assert.ok(cases > 100)
})

test('entering an entry body near ×, expanding, then sliding right: clicks where × was are ignored (randomized)', () => {
  let seed = 47
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
  let expandedCases = 0
  for (let round = 0; round < 600; round += 1) {
    const input = randomRow(rand)
    const { plan: base } = measuredStrip(input)
    if (base.fits) continue
    const lefts = leftEdges(base.widths, input.gap)
    for (let i = 0; i < base.widths.length; i += 1) {
      const zoneStart = lefts[i] + base.widths[i] - input.actionWidths[i]
      const bodyStart = Math.max(lefts[i], zoneStart - 30)
      const start = bodyStart + Math.floor(rand() * (zoneStart - bodyStart))
      const moves = Array.from({ length: 1 + Math.floor(rand() * 6) }, () => 1 + Math.floor(rand() * 10))
      const res = simulate({ input, start, moves })
      if (res.widths[i] > res.base[i]) expandedCases += 1
      if (res.x >= zoneStart && res.x < lefts[i] + base.widths[i]) {
        assert.notEqual(res.outcome, 'use', `x=${res.x} was the × of entry ${i} before it expanded`)
      }
    }
  }
  assert.ok(expandedCases > 50, `expansion should usually happen here (${expandedCases})`)
})

test('keyboard may borrow when a pointer at the same entry would lose its target', () => {
  const { layout } = measuredStrip({ available: 500, naturals: [300, 300, 300], minWidth: 110 })
  assert.equal(layout(1, 430), null)
  assert.deepEqual(layout(1).widths, [118, 320])
})
