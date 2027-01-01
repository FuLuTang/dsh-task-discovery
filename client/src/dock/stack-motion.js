// Enter / leave bookkeeping for the vertical list on the new-conversation page (REVISION-4).
// Pure: covered by test/client-stack-motion.test.js.
//
// A removed entry stays rendered for LEAVE_MS in the 'leave' phase (fades out while its row
// collapses, inert, skipped by focus), so the rest slide up smoothly; a new entry starts in
// 'enter' (fades in, slides up 4px) and becomes 'stable' after ENTER_MS. With reduced motion
// nothing lingers.

import { ROW_MOTION_MS } from '../ui/motion.js'
export const LEAVE_MS = ROW_MOTION_MS
export const ENTER_MS = ROW_MOTION_MS

/**
 * @typedef {{item:object, phase:'enter'|'stable'|'leave', since:number}} Slot
 */

/**
 * Merge the current items into the displayed slots.
 * - Items still present keep their slot (phase unchanged, item refreshed).
 * - Items that vanished become 'leave' at the position they had.
 * - New items are 'enter' (or 'stable' on the first render, so the page does not animate in).
 * @param {Slot[]} prev
 * @param {object[]} items - current items, in order, each with a string id.
 * @param {number} now
 * @param {{initial?: boolean, reducedMotion?: boolean}} [options]
 * @returns {Slot[]}
 */
export function reconcileSlots(prev, items, now, { initial = false, reducedMotion = false } = {}) {
  const byId = new Map(prev.map(slot => [slot.item.id, slot]))
  const present = new Set(items.map(item => item.id))
  const fresh = items.map((item) => {
    const old = byId.get(item.id)
    if (old && old.phase !== 'leave') return { item, phase: old.phase, since: old.since }
    return { item, phase: initial || reducedMotion ? 'stable' : 'enter', since: now }
  })
  if (reducedMotion) return fresh
  // Re-insert leaving slots where they were: after the slot that preceded them before.
  const out = fresh.slice()
  prev.forEach((slot, index) => {
    if (present.has(slot.item.id)) return
    const leaving = slot.phase === 'leave' ? slot : { item: slot.item, phase: 'leave', since: now }
    let at = 0
    for (let k = index - 1; k >= 0; k -= 1) {
      const pos = out.findIndex(s => s.item.id === prev[k].item.id)
      if (pos >= 0) { at = pos + 1; break }
    }
    out.splice(at, 0, leaving)
  })
  return out
}

/**
 * Advance phases by time: drop leave slots older than LEAVE_MS, settle enter slots older than
 * ENTER_MS. Returns the same array when nothing changes.
 * @param {Slot[]} slots
 * @param {number} now
 */
export function settleSlots(slots, now) {
  let changed = false
  const out = []
  for (const slot of slots) {
    if (slot.phase === 'leave' && now - slot.since >= LEAVE_MS) { changed = true; continue }
    if (slot.phase === 'enter' && now - slot.since >= ENTER_MS) { changed = true; out.push({ ...slot, phase: 'stable' }); continue }
    out.push(slot)
  }
  return changed ? out : slots
}

/** Milliseconds until the next phase change, or null when everything is stable. */
export function nextSettleIn(slots, now) {
  let next = null
  for (const slot of slots) {
    const span = slot.phase === 'leave' ? LEAVE_MS : slot.phase === 'enter' ? ENTER_MS : null
    if (span === null) continue
    const left = Math.max(0, slot.since + span - now)
    next = next === null ? left : Math.min(next, left)
  }
  return next
}

/**
 * Fixed width of the vertical list: decided once per mount, at the first render that shows
 * entries (their natural width); never changed afterwards. Null until then.
 * @param {number|null} current
 * @param {{measured:number, hasItems:boolean}} input
 * @returns {number|null}
 */
export function fixListWidth(current, { measured, hasItems }) {
  if (current !== null && current !== undefined) return current
  if (!hasItems || !Number.isFinite(measured) || measured <= 0) return null
  return Math.ceil(measured)
}

/**
 * Single-row transitions between two renders (ids in order): which chips leave, which arrive,
 * which stay (and may slide). Nothing animates on the first render.
 * @param {string[]|null} prevIds
 * @param {string[]} nextIds
 */
export function rowTransitions(prevIds, nextIds) {
  if (!prevIds) return { leaving: [], entering: [], staying: nextIds.slice() }
  const before = new Set(prevIds)
  const after = new Set(nextIds)
  return {
    leaving: prevIds.filter(id => !after.has(id)),
    entering: nextIds.filter(id => !before.has(id)),
    staying: nextIds.filter(id => before.has(id)),
  }
}
