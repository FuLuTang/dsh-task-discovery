import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dismissOwner, leftEdges, onBody, planStrip, rowWidth } from '../client/src/dock/row-layout.js'
import { measuredStrip } from './dock-layout-fixture.js'

for (const hoverFirst of [true, false]) {
  test(hoverFirst ? 'hover B then Tab to A ×' : 'Tab to A × then hover B', () => {
    const { layout } = measuredStrip({ available: 500, naturals: [150, 200], minWidth: 100 })
    const focus = { id: 0, dismiss: true }
    const first = hoverFirst ? dismissOwner(1, null) : dismissOwner(null, focus)
    assert.equal(layout(first).active, hoverFirst ? 1 : 0)
    const mixed = layout(dismissOwner(1, focus))
    assert.equal(mixed.active, 0)
    assert.deepEqual(mixed.widths, [170, 200])
    assert.equal(layout(dismissOwner(1, { id: 0, dismiss: false })).active, 1)
    assert.equal(layout(dismissOwner(1, null)).active, 1)
  })
}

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
  const { plan, layout } = measuredStrip({ available: 600, gap: 6, naturals: [150, 200, 180], minWidth: 120 })
  assert.equal(plan.collapsed, false)
  assert.equal(plan.fits, true)
  assert.deepEqual(plan.widths, [150, 200, 180])
  assert.deepEqual(layout(0).widths, [170, 200, 180])
})

test('exact fit counts as fitting (gaps included)', () => {
  const { plan, layout } = measuredStrip({ available: 312, gap: 6, naturals: [100, 100, 100], minWidth: 80 })
  assert.equal(plan.fits, true)
  assert.deepEqual(layout(1).widths, plan.widths)
})

test('ranked prefix keeps its budget and reserves the toggle during expansion', () => {
  const naturals = [200, 300, 400]
  const { plan, layout } = measuredStrip({ available: 600, gap: 6, naturals, minWidth: 100 })
  assert.equal(plan.hidden, 1)
  assert.deepEqual(plan.widths, [200, 300])
  assert.deepEqual(layout(1), { active: 1, widths: [200, 319], edge: 581 })
})

test('entries never shrink below the minimum; the others absorb it', () => {
  const { layout } = measuredStrip({ available: 420, gap: 6, naturals: [130, 400, 400], minWidth: 120 })
  assert.deepEqual(layout(1).widths, [120, 238])
})

test('an entry narrower than the minimum keeps its natural width as floor', () => {
  const { layout } = measuredStrip({ available: 340, gap: 6, naturals: [60, 400, 400], minWidth: 120 })
  assert.deepEqual(layout(1).widths, [60, 218])
})

test('retains the first suggestion and toggle when the minimums do not fit', () => {
  const { plan, layout } = measuredStrip({ available: 300, gap: 6, naturals: [200, 200, 200], minWidth: 110 })
  assert.equal(plan.hidden, 2)
  assert.deepEqual(layout(0).widths, [220])
  assert.equal(layout(1).active, -1)
})

test('does not collapse at the exact minimum budget', () => {
  const { plan, layout } = measuredStrip({ available: 342, gap: 6, naturals: [110, 110, 200], minWidth: 110 })
  assert.equal(plan.hidden, 0)
  assert.deepEqual(layout(2).widths, [110, 110, 110])
})

test('single and empty rows', () => {
  assert.deepEqual(measuredStrip({ available: 100, naturals: [], minWidth: 50 }).layout(0).widths, [])
  for (const available of [60, 100]) {
    const { layout } = measuredStrip({ available, naturals: [300], minWidth: 80 })
    assert.deepEqual(layout(0).widths, [available])
  }
})

test('pointer expansion borrows only the missing width, from the right first', () => {
  const { plan, layout } = measuredStrip({ naturals: [356, 239, 343], minWidth: 239,
    available: 890, gap: 6, actionWidths: [27, 27, 27] })
  assert.deepEqual(layout(1, 370).widths, [356, 259, 263])
  assert.deepEqual(plan.widths, [356, 239, 283])
  assert.equal(layout(1, 608), null)
})

test('each new focus starts at the ranked baseline, borrowing from the right first', () => {
  const { layout } = measuredStrip({ available: 730, naturals: [300, 300, 300], minWidth: 110 })
  assert.deepEqual(layout(1).widths, [288, 320, 110])
  assert.deepEqual(layout(2).widths, [288, 110, 320])
  assert.deepEqual(layout(-1).widths, [300, 300, 118])
})

// The user's rule plus the safety constraint, checked on random rows: whenever a layout is
// returned for a pointer at x, x lies on the target's main body afterwards (not on another
// entry, not on its own ↗ / ×). Starting points are any layout the strip could be showing.
test('stripLayout never leaves the pointer off the target body (randomized)', () => {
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
    const { plan: base, layout, offset, toggle } = measuredStrip({ available, gap, naturals, minWidth, actionWidths })
    const starts = [base.widths, ...base.widths.map((_, i) => layout(i).widths)]
    for (const current of starts) {
      const lefts = leftEdges(current, gap)
      for (let index = 0; index < current.length; index += 1) {
        const bodyEnd = lefts[index] + current[index] - actionWidths[index]
        for (let x = lefts[index]; x < bodyEnd; x += 4) {
          const widths = layout(index, x)?.widths
          if (!widths) { rejected += 1; continue }
          accepted += 1
          assert.ok(onBody(widths, gap, index, x, actionWidths[index]), `x=${x} index=${index}`)
          assert.equal(widths.length, count - base.hidden)
          assert.ok(rowWidth(widths, gap, toggle) + offset <= available, 'fits')
          widths.forEach((w, i) => assert.ok(w >= Math.min(naturals[i], minWidth[i]), 'mins kept'))
        }
      }
    }
  }
  assert.ok(rejected > 0 && accepted > rejected, `the rule should usually apply (accepted ${accepted}, rejected ${rejected})`)
})

test('keyboard focus (x = null) always gets the layout', () => {
  const { layout } = measuredStrip({ available: 600, naturals: [300, 300, 300], minWidth: 110 })
  assert.deepEqual(layout(0, null).widths, [320, 218])
})
