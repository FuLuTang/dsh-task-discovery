// Whole-dock show / hide motion. Pure: covered by test/client-presence.test.js.
//
// The dock used to unmount the moment it hid (a draft, a send) and mount fully drawn when it
// came back: on the new-conversation page, where DSH centres the composer stack vertically,
// that moved the title, the workspace row and the composer by half the dock's height in a
// single frame. Now it collapses / grows over the same 180 ms as a single entry's removal, so
// the centred stack glides; with reduced motion it switches at once.

/** Same duration as an entry's removal (styles/dock.css .tdx-stack-slot). */
export { ROW_MOTION_MS as PRESENCE_MS } from '../ui/motion.js'

/**
 * @typedef {'gone'|'enter'|'shown'|'leave'} PresencePhase
 * gone: nothing rendered. enter: growing in. shown: at rest. leave: the last content collapsing.
 */

/**
 * The phase after `visible` changed (or not).
 * @param {PresencePhase} phase
 * @param {boolean} visible
 * @param {boolean} reducedMotion
 * @returns {PresencePhase}
 */
export function presenceStep(phase, visible, reducedMotion) {
  if (visible) {
    if (phase === 'gone' || phase === 'leave') return reducedMotion ? 'shown' : 'enter'
    return phase
  }
  if (phase === 'shown' || phase === 'enter') return reducedMotion ? 'gone' : 'leave'
  return phase
}

/** Where an animated phase ends. */
export function presenceSettle(phase) {
  if (phase === 'enter') return 'shown'
  if (phase === 'leave') return 'gone'
  return phase
}

/** Phase of a dock mounting with `visible` (a conversation switch grows the suggestions in). */
export function presenceInitial(visible, reducedMotion) {
  return presenceStep('gone', visible, reducedMotion)
}
