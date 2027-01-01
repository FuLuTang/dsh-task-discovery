import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planRow, planStrip, shrinkProportional } from '../client/src/dock/row-layout.js'

const sum = a => a.reduce((x, y) => x + y, 0)

test('strip preserves earlier natural widths and only shortens the last visible title', () => {
  const strip = available => planStrip({ available, gap: 6, naturals: [300, 330, 350], minWidth: [233, 233, 233], moreWidth: 50 })
  for (const [available, hidden, widths] of [
    [875, 0, [300, 330, 233]], [874, 1, [300, 330]],
    [711, 1, [300, 330]], [595, 1, [300, 233]], [594, 2, [300]], [240, 2, [184]],
  ]) {
    const plan = strip(available)
    assert.equal(plan.hidden, hidden)
    assert.deepEqual(plan.widths, widths)
  }
})

test('wide strip spends remaining space on the next readable title, including short ones', () => {
  const strip = naturals => planStrip({ available: 890, gap: 6, naturals, minWidth: 239, moreWidth: 51 })
  assert.deepEqual(strip([577, 356, 343]).widths, [577, 250])
  assert.deepEqual(strip([600, 135, 343]).widths, [600, 135])
  assert.deepEqual(strip([600, 356]).widths, [600, 284])
  assert.equal(strip([600, 356]).hidden, 0)
})

test('strip respects short titles and rank; a lone suggestion never gets a toggle', () => {
  const strip = naturals => planStrip({ available: 361, gap: 6, naturals, minWidth: 233, moreWidth: 50 })
  assert.deepEqual(strip([100, 110, 125]).widths, [100, 110, 125])
  assert.deepEqual(strip([300, 300, 80]).widths, [300])
  assert.equal(strip([300, 300]).hidden, 1)
  assert.deepEqual(strip([500]).widths, [361])
  assert.equal(strip([]).hidden, 0)
})

test('everything fits at natural width', () => {
  const plan = planRow({ available: 600, gap: 6, naturals: [150, 200, 180], minWidth: 120 })
  assert.equal(plan.collapsed, false)
  assert.equal(plan.fits, true)
  assert.deepEqual(plan.widths, [150, 200, 180])
})

test('exact fit counts as fitting (gaps included)', () => {
  const plan = planRow({ available: 312, gap: 6, naturals: [100, 100, 100], minWidth: 80 })
  assert.equal(plan.fits, true)
})

test('shrinks proportionally when too wide, within budget', () => {
  const naturals = [200, 300, 400]
  const plan = planRow({ available: 600, gap: 6, naturals, minWidth: 100 })
  assert.equal(plan.collapsed, false)
  assert.equal(plan.fits, false)
  assert.ok(sum(plan.widths) <= 600 - 12)
  // proportional: ratios preserved within a pixel of rounding
  const ratio = plan.widths[0] / 200
  assert.ok(Math.abs(plan.widths[1] / 300 - ratio) < 0.01)
  assert.ok(Math.abs(plan.widths[2] / 400 - ratio) < 0.01)
})

test('entries never shrink below the minimum; the others absorb it', () => {
  const plan = planRow({ available: 420, gap: 6, naturals: [130, 400, 400], minWidth: 120 })
  assert.equal(plan.collapsed, false)
  assert.ok(plan.widths.every(w => w >= 120))
  assert.equal(plan.widths[0], 120)
  assert.ok(sum(plan.widths) <= 420 - 12)
})

test('an entry narrower than the minimum keeps its natural width as floor', () => {
  const plan = planRow({ available: 340, gap: 6, naturals: [60, 400, 400], minWidth: 120 })
  assert.equal(plan.widths[0], 60)
  assert.ok(plan.widths[1] >= 115 && plan.widths[2] >= 115)
})

test('collapses when the minimums do not fit', () => {
  const plan = planRow({ available: 300, gap: 6, naturals: [200, 200, 200], minWidth: 110 })
  assert.equal(plan.collapsed, true)
  assert.deepEqual(plan.widths, [])
})

test('does not collapse at the exact minimum budget', () => {
  const plan = planRow({ available: 342, gap: 6, naturals: [200, 200, 200], minWidth: 110 })
  assert.equal(plan.collapsed, false)
  assert.deepEqual(plan.widths, [110, 110, 110])
})

test('single and empty rows', () => {
  assert.deepEqual(planRow({ available: 100, gap: 6, naturals: [], minWidth: 50 }), { collapsed: false, fits: true, widths: [], base: [] })
  const one = planRow({ available: 100, gap: 6, naturals: [300], minWidth: 80 })
  assert.deepEqual(one, { collapsed: false, fits: false, widths: [100], base: [100] })
  assert.equal(planRow({ available: 60, gap: 6, naturals: [300], minWidth: 80 }).collapsed, true)
})

test('shrinkProportional hits the budget exactly before flooring', () => {
  const out = shrinkProportional([200, 300, 500], [50, 50, 50], 500)
  assert.ok(Math.abs(sum(out) - 500) < 1e-9)
})

import { expandUnderPointer, focusLayout, leftEdges, onBody } from '../client/src/dock/row-layout.js'

test('pointer expansion borrows only the missing width, from the right first', () => {
  const input = { baseWidths: [356, 239, 283], naturals: [356, 259, 343], minWidth: 239,
    available: 890, gap: 6, index: 1, x: 370, actionWidths: [27, 27, 27] }
  assert.deepEqual(expandUnderPointer(input), [356, 259, 263])
  assert.deepEqual(input.baseWidths, [356, 239, 283])
  assert.equal(expandUnderPointer({ ...input, x: 608 }), null)
})

test('focusLayout gives the target its full width and folds every other entry back', () => {
  const input = { available: 600, gap: 6, naturals: [300, 300, 300], minWidth: 110 }
  const mid = focusLayout({ ...input, index: 1 })
  assert.equal(mid[1], 300)
  assert.ok(mid[0] >= 110 && mid[2] >= 110, 'both sides yield, down to their minimum')
  assert.ok(Math.abs(mid[0] - mid[2]) <= 1, 'proportional on both sides')
  const last = focusLayout({ ...input, index: 2 })
  assert.equal(last[2], 300, 'the rightmost entry can expand too')
  assert.equal(focusLayout({ ...input, available: 1000, index: 0 }), null, 'nothing to do when all fits')
})

// The user's rule plus the safety constraint, checked on random rows: whenever a layout is
// returned for a pointer at x, x lies on the target's main body afterwards (not on another
// entry, not on its own ↗ / ×). Starting points are any layout the strip could be showing.
test('expandUnderPointer never leaves the pointer off the target body (randomized)', () => {
  let seed = 23
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
  let accepted = 0
  let rejected = 0
  for (let round = 0; round < 500; round += 1) {
    const count = 2 + Math.floor(rand() * 2)
    const naturals = Array.from({ length: count }, () => 90 + Math.floor(rand() * 400))
    const minWidth = naturals.map(() => 90 + Math.floor(rand() * 40))
    const actionWidths = naturals.map(() => 24 + Math.floor(rand() * 26))
    const available = 250 + Math.floor(rand() * 800)
    const gap = 6
    const base = planRow({ available, gap, naturals, minWidth })
    if (base.collapsed || base.fits) continue
    const starts = [base.widths, ...naturals.map((_, i) => focusLayout({ naturals, minWidth, available, gap, index: i }))]
    for (const current of starts) {
      const lefts = leftEdges(current, gap)
      for (let index = 0; index < count; index += 1) {
        const bodyEnd = lefts[index] + current[index] - actionWidths[index]
        for (let x = lefts[index]; x < bodyEnd; x += 4) {
          const widths = expandUnderPointer({ naturals, minWidth, available, gap, index, x, actionWidths })
          if (!widths) { rejected += 1; continue }
          accepted += 1
          assert.ok(onBody(widths, gap, index, x, actionWidths[index]), `x=${x} index=${index}`)
          assert.ok(widths.reduce((a, b) => a + b, 0) <= available - gap * (count - 1), 'fits')
          widths.forEach((w, i) => assert.ok(w >= Math.min(naturals[i], minWidth[i]), 'mins kept'))
        }
      }
    }
  }
  assert.ok(accepted > rejected, `the rule should usually apply (accepted ${accepted}, rejected ${rejected})`)
})

test('keyboard focus (x = null) always gets the layout', () => {
  const input = { available: 600, gap: 6, naturals: [300, 300, 300], minWidth: 110, actionWidths: [40, 40, 40] }
  assert.deepEqual(expandUnderPointer({ ...input, index: 0, x: null }), focusLayout({ ...input, index: 0 }))
})
