import { stripLayout } from './row-layout.js'

// A soft start, one small overshoot and a soft landing. The two smoothsteps
// meet at rest. Cap long horizontal moves so the bounce never exceeds 4px.
const smooth = t => t * t * (3 - 2 * t)

export const COLLAPSED_TOGGLE_WIDTH = 34

// Anchor the toggle to the suggestions, not the available composer space. Open, every row
// takes one width: the widest chip, or the last chip plus the collapse button beside it.
export function groupWidths(widths, natural, available, gap) {
  return {
    folded: stripLayout({ plan: { widths }, natural, available, gap, toggle: natural.moreWidth }).edge,
    expanded: stripLayout({ natural, available, gap, stacked: true, toggle: COLLAPSED_TOGGLE_WIDTH }).edge,
  }
}

export function settle(from, to, time) {
  const delta = to - from
  const peak = to + Math.sign(delta) * Math.min(4, Math.abs(delta) * 0.04)
  if (time <= 0) return from
  if (time >= 1) return to
  return time < 0.76
    ? from + (peak - from) * smooth(time / 0.76)
    : peak + (to - peak) * smooth((time - 0.76) / 0.24)
}

// A track spans [start, end] in the opening choreography. Closing mirrors the
// schedule, not the easing: the overshoot always belongs to the destination.
// Reversals reuse the last painted values, not the nominal timeline position:
// during overshoot or a second reversal these can be quite different.
export function motionTrack(time, closing, position = closing ? 1 : 0, snapshot = []) {
  let index = 0
  return (from, to, start = 0, end = 1, bounce = true) => {
    const a = snapshot[index++] ?? (closing ? to : from)
    const b = closing ? from : to
    const cursor = closing ? position * (1 - time) : position + (1 - position) * time
    const span = closing ? Math.min(position, end) - start : end - Math.max(position, start)
    const elapsed = closing ? cursor - start : end - cursor
    const t = span <= 0 ? time : 1 - elapsed / span
    if (time <= 0 || t <= 0) return a
    if (time >= 1 || t >= 1) return b
    return bounce ? settle(a, b, t) : a + (b - a) * smooth(t)
  }
}
