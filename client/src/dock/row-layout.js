// Width allocation for the single-row layout (PLAN §7, existing conversations).
// Pure: covered by test/client-row-layout.test.js.
//
// Rules (the user's wording: titles in full when they fit; otherwise the hovered one in full;
// the others keep at least the measured readable width):
//  - At rest, pack in rank order; only the last visible title may be shortened (planStrip).
//  - Spend spare space first, then borrow from the right, keeping the visible prefix.
//  - A pointer expansion is valid only if the same body remains under the pointer.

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

export function rowWidth(widths, gap, toggle = 0) {
  return widths.reduce((sum, w) => sum + w, toggle) + gap * Math.max(0, widths.length - (toggle ? 0 : 1))
}

// Animate around the current group centre, but lock its resting left edge during hover.
export function centreOffset(available, contentWidth) {
  return lockedRowOffset({ locked: Math.floor((available - contentWidth) / 2), available, contentWidth })
}

// A keyboard-focused × must keep its focus ring even when another chip is hovered.
export function dismissOwner(hoverId, focus) {
  return focus?.dismiss ? focus.id : hoverId ?? focus?.id
}

// Activation never changes the ranked prefix. A rejected body expansion still
// exposes a reachable dismiss button, without borrowing from its neighbours.
export function stripLayout({ plan, natural, available, gap, index, dismissSpace, x = null, offset = 0, stacked = false, toggle = 0, borrow = true }) {
  const { naturals, minWidth, actions } = natural
  const count = stacked ? naturals.length : plan.widths.length
  const active = index >= 0 && index < count ? index : -1
  const limit = Math.max(0, available - offset)
  const reserve = toggle ? toggle + gap : 0
  if (stacked) {
    const edge = Math.min(limit, Math.max(...naturals.map((w, i) =>
      w + (i === active ? dismissSpace : 0) + (i === count - 1 ? reserve : 0))))
    return { active, edge, widths: naturals.map((_, i) => Math.max(0, edge - (i === count - 1 ? reserve : 0))) }
  }
  const widths = plan.widths.slice()
  if (active >= 0) {
    const spare = Math.max(0, limit - rowWidth(widths, gap, toggle))
    const target = (borrow ? naturals[active] : widths[active]) + dismissSpace
    let needed = Math.max(0, target - widths[active])
    const free = Math.min(needed, spare)
    widths[active] += free
    needed -= free
    for (let i = widths.length - 1; borrow && i >= 0 && needed > 0; i--) {
      if (i === active) continue
      const floor = Array.isArray(minWidth) ? minWidth[i] : minWidth
      const take = Math.min(needed, Math.max(0, widths[i] - floor))
      widths[i] -= take
      widths[active] += take
      needed -= take
    }
    if (x != null && !onBody(widths, gap, active, x, actions[active] ?? 0)) return null
  }
  return { active, widths, edge: Math.min(available, rowWidth(widths, gap, toggle)) }
}

/**
 * Horizontal alignment of the single row (existing conversations). Centred within the composer
 * width when every entry fits. Lock the resting left edge before spending right-hand slack
 * on ×. Shortened rows start at the left edge, so hit testing keeps a fixed origin.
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
