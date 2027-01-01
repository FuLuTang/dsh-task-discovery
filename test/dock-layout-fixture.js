import { centreOffset, planSuggestionStrip, rowWidth, stripLayout } from '../client/src/dock/row-layout.js'

// Measure once, then evaluate every candidate against the same ranked prefix, as RowStrip does.
export function measuredStrip({ available, naturals, minWidth, gap = 6, moreWidth = 50,
  actionWidths = naturals.map(() => 30), dismissSpace = 20 }) {
  const items = naturals.map((_, id) => ({ id }))
  const { plan, natural } = planSuggestionStrip(items, { naturals, minWidth, moreWidth, actions: actionWidths }, available, gap)
  const toggle = plan.hidden ? moreWidth : 0
  const rest = rowWidth(plan.widths, gap, toggle)
  const offset = toggle ? centreOffset(available, rest) : plan.fits ? (available - rest) / 2 : 0
  const layout = (index, x = null) => stripLayout({ plan, natural, available, gap, index, x,
    dismissSpace, toggle, offset, borrow: !plan.fits })
  return { plan, offset, toggle, layout }
}
