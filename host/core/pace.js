// Automatic pacing. All time series stay local, outside the agent context.
import { DAY, HOUR } from './util.js'
import { localDateKey, systemTzOffset, dayUsage } from './budget.js'
import { INTENSITY_PRESETS, INTENSITY_EXTRA_PRESETS } from './config-schema.js'
import { savingSchedule, slowFactorAt } from './slow-period.js'

const dateNumber = (now, tz) => Date.parse(localDateKey(now, tz)) / DAY
const clamp01 = x => Math.max(0, Math.min(1, x))

// Keep one small bucket per observed day. Missing days after installation are zeros.
function bucket(state, now, tz) {
  const day = dateNumber(now, tz)
  const history = state.paceHistory ??= { since: day, days: {} }
  if (!history.days[day]) {
    for (const key of Object.keys(history.days)) if (+key < day - 32) delete history.days[key]
    history.days[day] = { visits: 0, clicks: 0 }
  }
  return history.days[day]
}

export function recordVisit(state, now, tz = systemTzOffset) {
  const hour = Math.floor(now / HOUR)
  if (state.lastVisitHour === hour) return
  state.lastVisitHour = hour
  const b = bucket(state, now, tz)
  b.visits++
  b.resultAgeMs = state.lastResultAt == null ? null : now - state.lastResultAt
}

export function recordExposure(state, now, tz = systemTzOffset) {
  bucket(state, now, tz).shown = true
}

export function recordClick(state, now, tz = systemTzOffset) {
  bucket(state, now, tz).clicks++
}

export function markPresent(state, now, reviews = true, tz = systemTzOffset) {
  const previous = state.lastUserSeenAt ?? now
  if (!reviews) state.catchUp = null
  else if (now - previous >= DAY) state.catchUp = { since: state.catchUp?.since ?? previous, at: now, roundDone: false }
  if (!state.catchUp) state.awayReports = []
  state.lastUserSeenAt = now
  bucket(state, now, tz).present = true
}

export const sameContent = (a, b) => ['title', 'detail', 'prompt'].every(key => (a[key] ?? '') === (b[key] ?? ''))

// A re-verification or list move is not a new result. Results never count as visits.
export function recordChange(state, event, previous, now) {
  if (previous && sameContent(event, previous)) return
  state.lastResultAt = now
}

// One observation per successful local day, OR-ing later discoveries into that day.
// A failed probe, downtime, or an unobserved day is not evidence of silence.
export function recordSupply(state, id, now, fresh, tz = systemTzOffset) {
  const channels = (state.paceRates ??= { at: now, channels: {} }).channels
  const local = channels[id] ??= {}
  const day = dateNumber(now, tz)
  if (local.day !== day) {
    local.day = day
    local.before = local.heat ?? 1
    local.fresh = false
  }
  local.fresh ||= fresh
  const keep = 2 ** (-1 / 3)
  local.heat = keep * local.before + (1 - keep) * Number(local.fresh)
}

function signals(state, now, tz) {
  const today = dateNumber(now, tz)
  const { since, days } = state.paceHistory ?? { since: today, days: {} }
  let covered = 0, weight = 0, repeat = 0, clicks = 0, mass = 0, count = 0
  let exposures = 0, clicked = false
  for (let age = 1; age <= 32; age++) {
    const day = today - age
    const b = days[day]
    if (age <= 16) {
      const w = 2 ** -Math.floor((age - 1) / 4)
      const seen = day < since ? 2 / 3 : Number(Boolean(b?.present || b?.visits || b?.clicks))
      covered += w * seen
      weight += w
      repeat += w * seen * 4 ** (1 - (b?.visits || 1))
    }
    if (day < since) continue
    count += b?.clicks ?? 0
    if (age <= 28) {
      const w = 2 ** (-age / 7)
      clicks += w * (b?.clicks ?? 0)
      mass += w
    }
    clicked ||= Boolean(b?.clicks)
    if (age <= 10 && !clicked && b?.shown) exposures++
  }
  const observed = Math.min(32, Math.max(0, today - since))
  const prior = Math.max(0, 2 - observed)
  return {
    d: covered / weight, f: covered ? repeat / covered : 1,
    c: (clicks + prior / 3) / (mass + prior),
    cr: (count + Math.max(0, 8 - observed) / 8) / Math.max(8, observed),
    e: days[today]?.clicks ? 0 : clamp01((exposures - 4) / 6),
  }
}

// Hours. Coverage sets the time scale; repeat visits and clicks have diminishing returns.
export function intervals({ d = 1, n = 1.5, f = 4 ** (1 - n), c = 2 / 3, cr = c, e = 0, z = 0, u = 1 } = {}) {
  const a = (1 - d) ** 4
  const g = 1 / (1 + 3 * c)
  // Review depth is not a popularity contest: one click in eight days is already on the plateau.
  const low = Math.max(0, 1 - 8 * cr) ** 2
  const M = Math.min(168, u * (14 + 2*f + 8*g) * (1 + .25*e) + 168*a)
  return {
    S: Math.min(72, u * (1 + .10*f + .12*g) * (1 + .2*e) * (1 + .4*z) + 120*a),
    P: Math.min(72, u * (8 + f + 2*g) * (1 + .4*e) + 120*a),
    Q: Math.min(168, u * (12 + 1.6*f + 2*g) * (1 + .4*e) * (1 + 4*z) + 120*a),
    M, R: Math.min(168, u * (24 + 2*f + 12*low) + 128*a),
    F: Math.max(M, u * (72 + 6*f) + 24*a),
  }
}

// Scheduling only: stretch future intervals, never interrupt a turn or put the budget in a prompt.
export function paceMultiplier({ used, limit, dayFraction }) {
  if (!limit) return 1
  const ahead = Math.max(0, used / limit - dayFraction)
  return 1 + 3 * ahead ** 2 / (ahead ** 2 + .25 ** 2)
}

const range = (xs, fallback) => xs.length ? [Math.min(...xs), Math.max(...xs)] : [fallback, fallback]

export function computePace({ state, cfg, channels, now, tz = systemTzOffset }) {
  const input = { ...signals(state, now, cfg.timeZone || tz), u: { frugal: 1.35, balanced: 1, active: .8 }[cfg.intensity] }
  const manual = key => cfg.paceOverrides?.includes(key)
  // Advanced settings are explicit overrides, not floors on the automatic curve.
  const choose = (key, hours) => manual(key) ? cfg[key] : Math.max(cfg[key], hours)
  const global = intervals(input)
  const localPace = ch => {
    const z = 1 - (state.paceRates?.channels[ch.id]?.heat ?? 1)
    const { S, P, Q } = intervals({ ...input, z })
    return {
      scriptIntervalMin: choose('scriptIntervalMin', Math.round(S * 60)),
      quietWakeHours: choose('quietWakeHours', Q),
      minWakeIntervalMin: Math.max(ch.minWakeIntervalMin ?? 0, P * 60),
      conversationWakeHours: choose('conversationWakeHours', P),
    }
  }
  const base = localPace({})
  const active = channels.filter(ch => ch.enabled && !ch.deleted)
  const scripts = [], pending = [], quiet = []
  for (const ch of active) {
    const p = localPace(ch)
    const conversation = ch.builtin === 'conversation'
    if (conversation || ch.scripts.length) {
      scripts.push(p.scriptIntervalMin)
      pending.push(conversation ? p.conversationWakeHours : p.minWakeIntervalMin / 60)
    }
    if (!ch.builtin) quiet.push(p.quietWakeHours)
  }
  const quota = cfg.investigationsPerDay
  const R = !quota ? 0 : manual('investigationsPerDay') ? 24 / quota : global.R
  const F = !cfg.discoveryIntervalDays ? 0 : choose('discoveryIntervalDays', global.F / 24) * 24
  const factor = paceMultiplier(dayUsage({ usage: state.usage, config: cfg, now, tz }))
  const slowFactorNow = slowFactorAt(now, savingSchedule(cfg, state))
  const awayDays = Math.max(0, now - (state.lastUserSeenAt ?? now)) / DAY
  const level = [14, 17, 24, 48].filter(bound => global.M <= bound).length + 1
  const reason = input.d < .5 ? (awayDays >= 7 ? 'absent_long' : 'absent_short') : input.e ? 'low_feedback'
    : quiet.some(q => q > base.quietWakeHours) ? 'quiet_sources' : input.d > .9 && input.c > .5 ? 'busy_engaged' : 'steady'
  const scriptIntervalRangeMin = range(scripts, base.scriptIntervalMin)
  const effective = {
    scriptIntervalMin: scriptIntervalRangeMin[0], scriptIntervalRangeMin,
    channelCheckHours: quiet.length ? quiet.reduce((x, y) => x + y, 0) / quiet.length : base.quietWakeHours,
    channelQuietRangeHours: range(quiet, base.quietWakeHours), channelPendingRangeHours: range(pending, global.P),
    mainWakeHours: global.M, reviewEveryHours: R, discoveryEveryHours: F, paceMultiplier: factor,
    slowActive: slowFactorNow > 1, slowFactorNow,
    reviewEveryDays: R / 24, discoveryEveryDays: F / 24,
  }
  // Only status serialization needs slider previews, never a heartbeat.
  function preview() {
    return Object.fromEntries(Object.keys(INTENSITY_PRESETS).map(intensity => {
      const preset = { ...cfg, intensity, ...INTENSITY_PRESETS[intensity], ...INTENSITY_EXTRA_PRESETS[intensity], paceOverrides: [] }
      return [intensity, computePace({ state, cfg: preset, channels, now, tz }).status.effective]
    }))
  }
  return { status: { k: 1 / factor, level, reason, awayDays, effective, get preview() { return preview() } }, localPace,
    feedbackWakeHours: cfg.feedbackWakeHours, review: { quota, hours: R } }
}
