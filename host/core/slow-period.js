import { offsetAt } from './budget.js'
import { DAY, MINUTE } from './util.js'

// Let a new installation finish its first discovery and opening review promptly.
export function savingSchedule(cfg, state) {
  if (!cfg.slowEnabled || !state.firstDiscoveryDone || state.kickoffPending) return null
  if (cfg.investigationsPerDay && state.openingReviewOwed && !state.reviewAts?.length) return null
  return cfg
}

// Walk the local schedule only up to the next price boundary. Overlapping
// periods form a union, never a second discount on the same elapsed time.
function segment(at, cfg) {
  const offset = offsetAt(cfg.slowTimeZone, at)
  const local = at + offset * MINUTE
  const weekday = new Date(local).getUTCDay() || 7
  const inDay = local - Math.floor(local / DAY) * DAY
  let end = DAY, factor = 1
  for (const { days, startMin, endMin } of cfg.slowPeriods) {
    if (!days.includes(weekday) || endMin * MINUTE <= inDay) continue
    if (startMin * MINUTE > inDay) end = Math.min(end, startMin * MINUTE)
    else {
      factor = cfg.slowFactor
      end = Math.min(end, endMin * MINUTE)
    }
  }
  return { factor, offset, until: at + end - inDay }
}

export const slowFactorAt = (at, schedule) => schedule ? segment(at, schedule).factor : 1

// Spend less without pausing work. Outside the selected hours time passes
// unchanged, even if a single heartbeat or restart spans several boundaries.
export function modelTime(from, to, schedule) {
  if (!schedule) return Math.max(0, to - from)
  let elapsed = 0
  while (from < to) {
    const { factor, offset, until } = segment(from, schedule)
    let end = Math.min(to, until)
    // A DST transition can skip or repeat a local boundary. Split there first.
    if (offsetAt(schedule.slowTimeZone, end - 1) !== offset) {
      let lo = from
      while (end - lo > 1) {
        const mid = Math.floor((lo + end) / 2)
        if (offsetAt(schedule.slowTimeZone, mid) === offset) lo = mid
        else end = mid
      }
    }
    elapsed += (end - from) / factor
    from = end
  }
  return elapsed
}
