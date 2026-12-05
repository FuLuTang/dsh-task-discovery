import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planRow, shrinkProportional } from '../client/src/dock/row-layout.js'

const sum = a => a.reduce((x, y) => x + y, 0)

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

test('hovered entry grows to natural width when the right side can yield', () => {
  const plan = planRow({ available: 600, gap: 6, naturals: [300, 300, 300], minWidth: 120, expanded: 0 })
  assert.equal(plan.widths[0], 300)
  assert.ok(plan.widths[1] >= 120 && plan.widths[2] >= 120)
  assert.ok(sum(plan.widths) <= 588)
})

test('a middle entry grows only into what the right side gives; the left keeps its base width', () => {
  const plan = planRow({ available: 600, gap: 6, naturals: [300, 300, 300], minWidth: 120, expanded: 1 })
  assert.equal(plan.widths[0], plan.base[0])
  assert.equal(plan.widths[2], 120)
  assert.equal(plan.widths[1], 588 - plan.base[0] - 120)
})

test('hovered entry is capped when others are already at their minimum', () => {
  const plan = planRow({ available: 400, gap: 6, naturals: [300, 500, 300], minWidth: 120, expanded: 1 })
  assert.equal(plan.widths[0], 120)
  assert.equal(plan.widths[2], 120)
  assert.equal(plan.widths[1], 400 - 12 - 240)
})

test('hover does nothing when everything fits', () => {
  const plan = planRow({ available: 1000, gap: 6, naturals: [100, 200, 300], minWidth: 120, expanded: 2 })
  assert.equal(plan.fits, true)
  assert.deepEqual(plan.widths, [100, 200, 300])
})

test('out-of-range hover index is ignored', () => {
  const a = planRow({ available: 500, gap: 6, naturals: [300, 300], minWidth: 100, expanded: 5 })
  const b = planRow({ available: 500, gap: 6, naturals: [300, 300], minWidth: 100 })
  assert.deepEqual(a, b)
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

import { leftEdges, slotAt } from '../client/src/dock/row-layout.js'

test('expanded entry keeps its left edge; only entries to its right yield', () => {
  const input = { available: 600, gap: 6, naturals: [300, 300, 300], minWidth: 120 }
  const base = planRow(input)
  for (const i of [0, 1, 2]) {
    const plan = planRow({ ...input, expanded: i })
    assert.deepEqual(plan.base, base.widths)
    assert.equal(leftEdges(plan.widths, 6)[i], leftEdges(base.widths, 6)[i], `left edge of ${i}`)
    for (let j = 0; j < i; j += 1) assert.equal(plan.widths[j], base.widths[j], `left neighbour ${j} unchanged`)
    assert.ok(plan.widths[i] >= base.widths[i], 'never narrower than base')
    assert.ok(plan.widths.reduce((a, b) => a + b, 0) <= 600 - 12)
  }
})

test('slotAt maps x to base slots; gaps belong to the left entry', () => {
  const base = [100, 100, 100]
  assert.equal(slotAt(base, 6, -1), null)
  assert.equal(slotAt(base, 6, 0), 0)
  assert.equal(slotAt(base, 6, 99), 0)
  assert.equal(slotAt(base, 6, 103), 0)
  assert.equal(slotAt(base, 6, 106), 1)
  assert.equal(slotAt(base, 6, 400), 2)
  assert.equal(slotAt([], 6, 10), null)
})

// The no-jitter guarantee: for every pointer x, the entry RowStrip expands (slotAt on the
// base layout) is the entry drawn under x in the resulting expanded layout. So expanding
// never moves another entry under the pointer and hover cannot oscillate.
test('the expanded entry is always the one under the pointer (randomized)', () => {
  let seed = 7
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
  for (let round = 0; round < 400; round += 1) {
    const count = 1 + Math.floor(rand() * 3)
    const naturals = Array.from({ length: count }, () => 60 + Math.floor(rand() * 400))
    const minWidth = 80 + Math.floor(rand() * 60)
    const available = 150 + Math.floor(rand() * 900)
    const gap = 6
    const base = planRow({ available, gap, naturals, minWidth })
    if (base.collapsed || base.fits) continue
    for (let x = 0; x < available; x += 3) {
      const i = slotAt(base.base, gap, x)
      const plan = planRow({ available, gap, naturals, minWidth, expanded: i })
      const lefts = leftEdges(plan.widths, gap)
      const start = lefts[i]
      const end = i === count - 1 ? available : lefts[i] + plan.widths[i] + gap
      assert.ok(x >= start && x < Math.max(end, start + plan.widths[i] + gap),
        `x=${x} slot=${i} drawn=[${start},${end}) naturals=${naturals} avail=${available}`)
    }
  }
})

import { expandUnderPointer, focusLayout, onBody } from '../client/src/dock/row-layout.js'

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
