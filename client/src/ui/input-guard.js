// Input-modality tracking and click guards against layout shifts. Pure helpers are covered by
// test/client-input-guard.test.js; the tracker itself is a few document listeners.

let modality = 'pointer'

export function focusVisible(el, fallback = true) {
  try { return el.matches(':focus-visible') } catch { return fallback }
}

export function consumePress(ref, now = Date.now()) {
  const press = ref.current
  ref.current = null
  return press && now - press.at < 2000 ? press.type : null
}

/**
 * Track whether the latest interaction came from the keyboard or a pointer.
 * @param {Document} doc
 * @returns {() => void} disposer
 */
export function installModalityTracker(doc) {
  const onKey = (event) => {
    if (event.metaKey || event.altKey || event.ctrlKey) return
    modality = 'keyboard'
  }
  const onPointer = () => { modality = 'pointer' }
  doc.addEventListener('keydown', onKey, true)
  doc.addEventListener('pointerdown', onPointer, true)
  doc.addEventListener('mousedown', onPointer, true)
  return () => {
    doc.removeEventListener('keydown', onKey, true)
    doc.removeEventListener('pointerdown', onPointer, true)
    doc.removeEventListener('mousedown', onPointer, true)
  }
}

export const currentModality = () => modality

/**
 * Focus may expand a chip only when keyboard navigation brought it there. A mouse press on a
 * button focuses it in Chrome, and focus moved by code after a removal must not reflow either.
 * @param {{modality:'keyboard'|'pointer', focusVisible:boolean, programmatic:boolean}} input
 */
export function shouldExpandOnFocus({ modality: m, focusVisible, programmatic }) {
  return !programmatic && m === 'keyboard' && focusVisible
}

/** How long after a removal a pointer click on an entry's main body is always ignored. */
export const REMOVAL_GUARD_MS = 400
/** Hard upper bound: after this, clicks are never ignored, so nothing can stay unclickable. */
export const REMOVAL_GUARD_MAX_MS = 1500

/**
 * After a removal the next entry slides under the resting pointer. Decide whether a click on an
 * entry's main body is ignored.
 *  - pointerType is the type of a pointer press recorded on this entry right before the click,
 *    or null when there was none (keyboard, screen readers, other assistive tech): never blocked.
 *    (A click's `detail` is not used: screen readers may report 0 or 1.)
 *  - Touch and pen: blocked only for REMOVAL_GUARD_MS (a still finger produces no move events).
 *  - Mouse: blocked for REMOVAL_GUARD_MS; after that, still blocked while the mouse has not moved
 *    since the removal.
 *  - Nothing is blocked after REMOVAL_GUARD_MAX_MS.
 * @param {{now:number, removedAt:number|null, pointerType:string|null, movedSince:boolean}} input
 */
export function isUseBlocked({ now, removedAt, pointerType, movedSince }) {
  if (removedAt === null || removedAt === undefined || !pointerType) return false
  const elapsed = now - removedAt
  if (elapsed >= REMOVAL_GUARD_MAX_MS || elapsed < 0) return false
  if (elapsed < REMOVAL_GUARD_MS) return true
  return pointerType === 'mouse' && !movedSince
}
