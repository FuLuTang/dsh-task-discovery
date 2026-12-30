import { DAY } from './util.js'

// Host policy only. The review and the offer write use exactly the same gate.
const MIN_NOTES = 3, MIN_SESSIONS = 2, MIN_SPAN = 7 * DAY
const LOOKBACK = 60 * DAY, COOLDOWN = 14 * DAY, DISPLAY_TIME = 7 * DAY

/** @typedef {import('./types.js').TdGap} TdGap */

/** @param {readonly TdGap[]} gaps @param {number} now */
export function reviewGaps(gaps, now) {
  if (gaps.some(g => g.status === 'offered' || (g.offeredAt != null && now - g.statusAt < COOLDOWN))) return []
  return matureGaps(gaps, now)
}

/** @param {readonly TdGap[]} gaps @param {number} now */
export function matureGaps(gaps, now) {
  const ready = []
  for (const gap of gaps) {
    if (gap.status !== 'open') continue
    const sightings = gap.sightings.filter(s => now - s.at <= LOOKBACK)
    if (sightings.length < MIN_NOTES || new Set(sightings.map(s => s.sessionId)).size < MIN_SESSIONS) continue
    const times = sightings.map(s => s.at)
    if (Math.max(...times) - Math.min(...times) >= MIN_SPAN) ready.push({ ...gap, sightings })
  }
  return ready
}

/** An unseen offer never expires. A late read does not restart the cooldown.
 * @param {TdGap} gap @param {number} now */
export function expireOffer(gap, now) {
  if (gap.status !== 'offered' || gap.firstShownAt == null || now - gap.firstShownAt < DISPLAY_TIME) return gap
  return { ...gap, status: /** @type {const} */ ('declined'), statusReason: '无人理会', statusAt: gap.firstShownAt + DISPLAY_TIME }
}
