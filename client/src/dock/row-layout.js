// Width allocation for the single-row layout (PLAN §7, existing conversations).
// Pure: covered by test/client-row-layout.test.js.
//
// Rules (the user's wording: titles in full when they fit; otherwise the hovered one in full;
// the others keep at least the measured readable width):
//  - At rest, pack in rank order; only the last visible title may be shortened (planStrip).
//  - For hover redistribution use the proportional planner (planRow).
//  - The entry under the pointer (immediately) or keyboard focus takes its full width and all others shrink
//    towards their minimums on both sides (focusLayout). For a pointer the layout is accepted
//    only if the pointer still lies on that entry's main body afterwards (expandUnderPointer);
//    otherwise nothing moves and the hover card shows the full text.

/**
 * Proportional shrink with per-entry floors.
 * Finds s in [0, 1] such that sum(max(min_i, natural_i * s)) == budget.
 * @param {number[]} naturals
 * @param {number[]} mins - each <= the matching natural.
 * @param {number} budget
 * @returns {number[]}
 */
export function shrinkProportional(naturals, mins, budget) {
  const count = naturals.length
  if (count === 0) return []
  const total = naturals.reduce((a, b) => a + b, 0)
  if (total <= budget) return naturals.slice()
  const frozen = new Array(count).fill(false)
  let scale = 0
  for (let pass = 0; pass <= count; pass += 1) {
    let frozenSum = 0
    let activeSum = 0
    for (let i = 0; i < count; i += 1) {
      if (frozen[i]) frozenSum += mins[i]
      else activeSum += naturals[i]
    }
    scale = activeSum > 0 ? Math.max(0, (budget - frozenSum) / activeSum) : 0
    let changed = false
    for (let i = 0; i < count; i += 1) {
      if (!frozen[i] && naturals[i] * scale < mins[i]) {
        frozen[i] = true
        changed = true
      }
    }
    if (!changed) break
  }
  return naturals.map((n, i) => (frozen[i] ? mins[i] : Math.min(n, n * scale)))
}

/**
 * @param {object} input
 * @param {number} input.available - container content width in px.
 * @param {number} input.gap - gap between entries in px.
 * @param {number[]} input.naturals - each entry's full width in px.
 * @param {number|number[]} input.minWidth - width of icon + 15 CJK characters (incl. padding and
 *   trailing buttons) in px; one value for all entries or one per entry.
 * @returns {{collapsed: boolean, fits: boolean, widths: number[], base: number[]}}
 *   `fits`: nothing is truncated. `base`: widths without hover, for hit-testing.
 *   Widths are floored to whole pixels.
 */
export function planRow({ available, gap, naturals, minWidth }) {
  const count = naturals.length
  if (count === 0) return { collapsed: false, fits: true, widths: [], base: [] }
  const gaps = gap * (count - 1)
  const budget = available - gaps
  const naturalSum = naturals.reduce((a, b) => a + b, 0)
  if (naturalSum <= budget) {
    const widths = naturals.map(Math.floor)
    return { collapsed: false, fits: true, widths, base: widths }
  }

  const mins = naturals.map((n, i) => Math.min(n, Array.isArray(minWidth) ? minWidth[i] : minWidth))
  const minSum = mins.reduce((a, b) => a + b, 0)
  if (minSum > budget) return { collapsed: true, fits: false, widths: [], base: [] }

  const base = shrinkProportional(naturals, mins, budget).map(Math.floor)
  return { collapsed: false, fits: false, widths: base, base }
}

/** Reserve the measured toggle and its gap only when something is actually hidden.
 * Even below one readable title, keep the first suggestion rather than just a button. */
export function planStrip({ available, gap, naturals, minWidth, moreWidth }) {
  // Try without a toggle first: its space may be exactly what the final title needs.
  for (const budget of [available, available - moreWidth - gap]) {
    const widths = []
    let remaining = Math.max(0, budget)
    for (const [i, natural] of naturals.entries()) {
      const minimum = Array.isArray(minWidth) ? minWidth[i] : minWidth
      if (i && remaining < Math.min(natural, minimum)) break
      const width = Math.min(remaining, natural)
      widths.push(width)
      if (width < natural) break
      remaining -= width + gap
    }
    const hidden = naturals.length - widths.length
    if (!hidden || budget < available) {
      const fits = !widths.length || widths.at(-1) === naturals[widths.length - 1]
      return { collapsed: false, fits, widths, base: widths, hidden }
    }
  }
}

// Measure the optional trailing reminder, but never reserve a +N toggle for it.
// The rendered chips, focus targets and hover geometry all use the same prefix.
export function planSuggestionStrip(items, measured, available, gap) {
  const ready = available > 0 && measured?.naturals.length === items.length
  const plan = ready ? planStrip({ ...measured, available, gap }) : null
  const last = items.at(-1)
  if (!(last?.projectStar || last?.offerId) || (plan?.fits && !plan.hidden)) return { items, natural: measured, plan }
  const real = items.slice(0, -1)
  if (!ready) return { items: real, natural: null, plan: null }
  const natural = { ...measured, naturals: measured.naturals.slice(0, -1), actions: measured.actions.slice(0, -1) }
  const baseline = planStrip({ ...natural, available, gap })
  // Only the extra may shrink. A +N toggle or even one pixel lost by a real chip disqualifies it.
  if (!plan.hidden && !baseline.hidden && baseline.widths.every((w, i) => w === plan.widths[i])) {
    return { items, natural: measured, plan }
  }
  return { items: real, natural, plan: baseline }
}

/**
 * Layout that gives one entry (under the pointer or keyboard focus) its full width.
 * Every other entry shrinks towards its own minimum, proportionally, on both sides; whatever
 * was expanded before is folded back (the result does not depend on history).
 * @param {object} input
 * @param {number[]} input.naturals
 * @param {number|number[]} input.minWidth - as in planRow.
 * @param {number} input.available
 * @param {number} input.gap
 * @param {number} input.index
 * @returns {number[]|null} floored widths, or null when the row fits or collapses (nothing to do).
 */
export function focusLayout({ naturals, minWidth, available, gap, index }) {
  const base = planRow({ available, gap, naturals, minWidth })
  if (base.collapsed || base.fits) return null
  const count = naturals.length
  if (index < 0 || index >= count) return null
  const budget = available - gap * (count - 1)
  const mins = naturals.map((n, i) => Math.min(n, Array.isArray(minWidth) ? minWidth[i] : minWidth))
  const others = naturals.map((_, i) => i).filter(i => i !== index)
  const othersMin = others.reduce((a, i) => a + mins[i], 0)
  const own = Math.max(base.widths[index], Math.floor(Math.min(naturals[index], budget - othersMin)))
  const rest = shrinkProportional(others.map(i => naturals[i]), others.map(i => mins[i]), budget - own)
  const widths = new Array(count)
  widths[index] = own
  others.forEach((i, k) => { widths[i] = Math.max(mins[i], Math.floor(rest[k])) })
  return widths
}

/**
 * Whether x (relative to the row's left edge) lies on the main body of entry `index`:
 * inside the entry and left of its trailing buttons (↗, ×).
 * @param {number[]} widths
 * @param {number} gap
 * @param {number} index
 * @param {number} x
 * @param {number} actionWidth - width of the entry's trailing button zone, measured.
 */
export function onBody(widths, gap, index, x, actionWidth) {
  const left = leftEdges(widths, gap)[index]
  return x >= left && x < left + widths[index] - actionWidth
}

/**
 * focusLayout() for a pointer at x, accepted only if afterwards the pointer still lies on the
 * same entry's main body (not another entry, not its own ↗ or ×). Otherwise null: the entry
 * is not expanded and the hover card shows the full text instead.
 * @param {object} input - focusLayout input plus:
 * @param {number|null} input.x - pointer x relative to the row; null for keyboard focus.
 * @param {number[]} input.actionWidths - per entry trailing-button zone widths.
 * @returns {number[]|null}
 */
export function expandUnderPointer({ naturals, minWidth, available, gap, index, x, actionWidths, baseWidths }) {
  // The resting strip is packed by rank, not proportionally. Borrow only what
  // the target needs, from the right first to keep its left edge stationary.
  let widths
  if (baseWidths && x != null && index >= 0 && index < baseWidths.length) {
    widths = baseWidths.slice()
    let needed = naturals[index] - widths[index]
    for (let i = widths.length - 1; i >= 0 && needed > 0; i--) {
      if (i === index) continue
      const floor = Array.isArray(minWidth) ? minWidth[i] : minWidth
      const take = Math.min(needed, Math.max(0, widths[i] - floor))
      widths[i] -= take
      widths[index] += take
      needed -= take
    }
  } else {
    widths = focusLayout({ naturals, minWidth, available, gap, index })
  }
  if (!widths) return null
  if (x === null || x === undefined) return widths
  return onBody(widths, gap, index, x, actionWidths[index] ?? 0) ? widths : null
}

/**
 * Horizontal alignment of the single row (existing conversations). Centred within the composer
 * width only when every entry fits at its natural width: then no entry can expand (focusLayout
 * returns null), so centring never moves anything under the pointer. When entries are shrunk
 * they fill the row from its left edge (their widths sum to the available width, up to a few px
 * of rounding), exactly as before, so expansion keeps its "the entry under the pointer stays
 * put" check (expandUnderPointer) against a fixed left edge.
 * @param {{fits:boolean, collapsed:boolean}|null} plan
 * @returns {'center'|'start'}
 */
export function rowAlignment(plan) {
  if (!plan) return 'start'
  return plan.collapsed || plan.fits ? 'center' : 'start'
}

/**
 * Left padding of a centred row while the pointer is inside it: the offset is locked at the
 * value it had when the pointer entered, so live updates (a suggestion added or removed) do not
 * re-centre the row under the pointer. Never more than the room left by the current content.
 * Re-centred when the pointer leaves (null lock).
 * @param {{locked:number|null, contentWidth:number, available:number}} input
 * @returns {number|null} padding in px, or null when not locked (CSS centring applies).
 */
export function lockedRowOffset({ locked, contentWidth, available }) {
  if (locked === null || locked === undefined || !Number.isFinite(locked)) return null
  return Math.max(0, Math.min(locked, available - contentWidth))
}

/** Whether the visible set or order of suggestions changed (ids in order). */
export function itemsShifted(prevIds, nextIds) {
  if (!prevIds) return false
  return prevIds.length !== nextIds.length || prevIds.some((id, i) => id !== nextIds[i])
}

/**
 * Hover state machine with the "touched a button" rule (revision 3 review).
 * Once the pointer has been on an entry's ↗ or × it does not expand that entry until the pointer
 * leaves the entry: a small slide from × onto the body must not push × away under the finger.
 * @param {{index:number, touchedAction:boolean}|null} prev - state for the entry under the pointer.
 * @param {{index:number|null, onAction:boolean, shownIndex:number}} input
 * @returns {{state:{index:number, touchedAction:boolean}|null, decision:'expand'|'none', changedEntry:boolean}}
 */
export function hoverStep(prev, { index, onAction, shownIndex }) {
  const valid = index !== null && index !== undefined && !Number.isNaN(index)
  const changedEntry = !valid || !prev || prev.index !== index
  if (!valid) return { state: null, decision: 'none', changedEntry }
  const touchedAction = !!onAction || (!changedEntry && prev.touchedAction)
  const state = { index, touchedAction }
  const decision = touchedAction || index === shownIndex ? 'none' : 'expand'
  return { state, decision, changedEntry }
}

/**
 * Which chip and which part of it an element belongs to. Inline links (web or conversation)
 * and the trailing buttons are "buttons"; everything else inside a chip is its body.
 * @param {Element|null} el
 * @returns {{index:number|null, part:'body'|'link'|'action'|'none'}}
 */
export function pointerTarget(el) {
  const chip = el?.closest?.('[data-chip-index]')
  if (!chip) return { index: null, part: 'none' }
  const index = Number(chip.getAttribute('data-chip-index'))
  if (el.closest('.tdx-item-action')) return { index, part: 'action' }
  if (el.closest('.tdx-inline-link')) return { index, part: 'link' }
  return { index, part: 'body' }
}

/** Delay of the second expansion re-check (matches the chip width transition). */
export const RECHECK_DELAY_MS = 200
/** Pointer travel after an expansion that counts as "moving on" (cancels the delayed re-check). */
export const RECHECK_MOVE_PX = 3

/**
 * Whether the delayed re-check still applies: only while the pointer stayed within
 * RECHECK_MOVE_PX of where it was when the chip expanded. Both re-checks look at that original
 * point, never at the current one: a user moving towards a link or × is not a misclick.
 * @param {{x:number, y:number}} expandedAt
 * @param {{x:number, y:number}|null} now
 * @returns {'verify'|'skip'}
 */
export function expansionRecheck(expandedAt, now) {
  if (!expandedAt || !now) return 'skip'
  return Math.hypot(now.x - expandedAt.x, now.y - expandedAt.y) > RECHECK_MOVE_PX ? 'skip' : 'verify'
}

/** Whether the pointer still rests on the same part of the same chip. */
export function samePointerTarget(before, after) {
  return !!before && !!after && before.index === after.index && before.part === after.part
}

/**
 * Row-relative x range [start, end) of an entry's trailing buttons in a given layout.
 * @param {number[]} widths
 * @param {number} gap
 * @param {number} index
 * @param {number} actionWidth
 */
export function actionZone(widths, gap, index, actionWidth) {
  const left = leftEdges(widths, gap)[index]
  const end = left + widths[index]
  return { index, start: end - actionWidth, end }
}

/**
 * Whether a click on entry `index`'s main body at x must be ignored because x lies where that
 * entry's ↗ / × were just before it expanded (the zone stays armed until the pointer leaves the entry).
 * @param {{index:number, start:number, end:number}|null} zone
 * @param {number} index
 * @param {number} x
 */
export function inDeadZone(zone, index, x) {
  return !!zone && zone.index === index && x >= zone.start && x < zone.end
}

/**
 * Left edge of each entry for the given widths.
 * @param {number[]} widths
 * @param {number} gap
 */
export function leftEdges(widths, gap) {
  const out = []
  let x = 0
  for (const w of widths) {
    out.push(x)
    x += w + gap
  }
  return out
}
