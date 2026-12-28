// Automatic pacing. Only `status` crosses the HTTP boundary; none of this is agent context.
import { DAY } from './util.js'
import { localDateKey, systemTzOffset } from './budget.js'
import { discoverySkipStreak } from './events.js'
import { reviewIntervalDays } from './due.js'

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
const bounded = (base, target, cap) => clamp(target, base, Math.max(base, cap))
const decay = (days, halfLife) => 2 ** (-Math.max(0, days) / halfLife)
export const presenceFactor = days => 0.18 + 0.82 * decay(days - 0.5, 2.5)
export const activityFactor = rate => clamp(Math.sqrt((rate + 0.5) / 2), 0.65, 1.35)
export const batchHours = k => 36 * Math.max(0, (0.50 - k) / 0.40)

// Keep rates in events/day. A neutral prior fades from installation, not from each restart.
function rates(prev, now, initial = 0, inc = 0) {
  const days = (now - prev.at) / DAY
  return {
    at: now,
    fast: (prev.fast ?? initial) * decay(days, 3) + inc * Math.LN2 / 3,
    slow: (prev.slow ?? initial) * decay(days, 14) + inc * Math.LN2 / 14,
  }
}

export function recordSignal(state, channelId, key, now) {
  const all = state.paceRates ??= { at: now, channels: {} }
  all[key] = rates(all[key] ?? all, now, 1.5, 1)
  if (channelId) {
    const local = all.channels[channelId] ??= { at: now }
    local[key] = rates(local[key] ?? local, now, 0, 1)
  }
}

export const sameContent = (a, b) => ['title', 'detail', 'prompt'].every(key => (a[key] ?? '') === (b[key] ?? ''))

// One change per item per local day. A metadata refresh or a list move is not new information.
export function recordChange(state, event, previous, now) {
  const day = localDateKey(now, systemTzOffset)
  if (previous && sameContent(event, previous)) return
  if (state.changeDay !== day) {
    state.changeDay = day
    state.changedIds = []
  }
  if (state.changedIds.includes(event.id)) return
  state.changedIds.push(event.id)
  recordSignal(state, event.channelId, 'changes', now)
}

export function markPresent(state, now, reviews = true) {
  const previous = state.lastUserSeenAt ?? now
  if (!reviews) state.catchUp = null
  else if (now - previous >= DAY) state.catchUp = { since: state.catchUp?.since ?? previous, at: now, roundDone: false }
  if (!state.catchUp) state.awayReports = []
  state.lastUserSeenAt = now
}

export function feedbackFactor(events, now) {
  let positive = 2, total = 6
  for (const e of events) {
    if (e.status !== 'clicked' && e.status !== 'skipped') continue
    const weight = decay((now - e.statusAt) / DAY, 14)
    if (e.status === 'clicked') positive += weight
    total += weight * (e.status === 'clicked' ? 1 : e.statusReason === 'not-interested' ? 1.5 : 0.5)
  }
  return clamp(3 * positive / total, 0.55, 1.35)
}

export function staleFactor(shown, occupied, cap) {
  if (!shown.length || occupied * 3 < cap * 2) return 1
  const share = shown.filter(e => e.shownDays >= 4).length / shown.length
  return 1 - 0.5 * Math.max(0, share - 0.5)
}

const ratio = (reports, changes) => (reports + 2) / (changes + 2)
export function channelFactors(ch, local, slope, now) {
  const streak = Math.max(local?.quiet ?? 0, ch.failStreak ?? 0)
  const r = ratio(local?.reports ? rates(local.reports, now).fast : 0, local?.changes ? rates(local.changes, now).fast : 0)
  const noise = slope > 0.2 || r > 1.5 ? 1 / clamp(1 + Math.max(0, slope) + 0.35 * Math.max(0, r - 1.5), 1, 3) : 1
  return { noise, factor: Math.max(0.25, noise * 2 ** -Math.min(2, streak)) }
}

export function reviewPace(perDay, k, streak, dueLead) {
  if (!perDay) return { quota: 0, days: 0 }
  const q = perDay * k
  const interval = q < 0.6 ? clamp(Math.round(1 / q), 2, dueLead ? 4 : 7) : 1
  return { quota: q >= 1.35 ? 2 : 1, days: Math.max(interval, reviewIntervalDays(streak)) }
}

export function computePace({ state, cfg, events, channels, leads, now, tz = systemTzOffset }) {
  const awayDays = Math.max(0, now - (state.lastUserSeenAt ?? now)) / DAY
  const presence = presenceFactor(awayDays)
  const all = state.paceRates ?? { at: now, channels: {} }
  const changes = rates(all.changes ?? all, now, 1.5)
  const reports = rates(all.reports ?? all, now, 1.5)
  const slope = Math.log(ratio(reports.fast, changes.fast) / ratio(reports.slow, changes.slow))
  const activity = activityFactor(changes.fast)
  const fb = feedbackFactor(events, now)
  const ids = new Set(state.lists.global)
  const stale = staleFactor(events.filter(e => ids.has(e.id) && e.shownDays > 0), ids.size, cfg.listCap)
  const coefficient = feedback => clamp(0.70 * presence * activity * clamp(feedback * stale, 0.45, 1.35), 0.10, 1)
  const k = coefficient(fb)
  const discoveries = events.filter(e => e.kind === 'discovery' && (e.status === 'skipped' || e.status === 'clicked'))
  const reviewK = discoveries.length ? coefficient(feedbackFactor(discoveries, now)) : k
  const today = localDateKey(now, tz)
  const dueLead = awayDays <= 0.5 && leads.some(l => l.status === 'open' && (!l.notBefore || l.notBefore <= today))
  const review = reviewPace(cfg.investigationsPerDay, reviewK, discoverySkipStreak(discoveries), dueLead)
  const machine = channels.some(c => c.builtin === 'machine' && c.enabled && !c.deleted && c.scripts.length)
  const discoveryEveryDays = bounded(cfg.discoveryIntervalDays, Math.round(cfg.discoveryIntervalDays * (machine ? 2 : 1) / k), 30)
  const scriptIntervalMin = bounded(cfg.scriptIntervalMin, Math.round(cfg.scriptIntervalMin / Math.sqrt(k)), 240)
  const feedbackWakeHours = state.feedbackQueue.some(f => f.reason === 'not-interested') ? cfg.feedbackWakeHours : bounded(cfg.feedbackWakeHours, cfg.feedbackWakeHours / k, 24)
  const conversationWakeHours = bounded(cfg.conversationWakeHours, cfg.conversationWakeHours / k, 48)
  const windowHours = batchHours(k)
  const localPace = ch => {
    const { noise, factor } = channelFactors(ch, all.channels[ch.id], slope, now)
    const quietWakeHours = bounded(cfg.quietWakeHours, cfg.quietWakeHours / (k * factor), 48)
    const minWakeIntervalMin = bounded(ch.minWakeIntervalMin, ch.minWakeIntervalMin / noise, 48 * 60)
    return { quietWakeHours, conversationWakeHours, minWakeIntervalMin, noise }
  }
  const checks = channels.filter(c => !c.builtin && c.enabled && !c.deleted).map(localPace)
  const baseHours = bounded(cfg.quietWakeHours, cfg.quietWakeHours / k, 48)
  const channelCheckHours = checks.length ? checks.reduce((sum, c) => sum + c.quietWakeHours, 0) / checks.length : baseHours
  const level = channelCheckHours <= 4 ? 5 : channelCheckHours <= 8 ? 4 : channelCheckHours <= 16 ? 3 : channelCheckHours <= 30 ? 2 : 1
  const reasons = [
    [presence, awayDays >= 7 ? 'absent_long' : 'absent_short'],
    [activity, activity > 1 ? 'busy_engaged' : 'quiet_sources'],
    [fb, fb > 1 ? 'busy_engaged' : 'low_feedback'], [stale, 'queue_stale'],
    [baseHours / channelCheckHours, checks.some(c => c.noise < 1) ? 'noisy_channels' : 'quiet_sources'],
  ]
  const impact = pair => Math.abs(Math.log(pair[0]))
  const top = reasons.sort((a, b) => impact(b) - impact(a))[0]
  const reason = impact(top) < 0.01 ? 'steady' : top[1]
  const effective = { scriptIntervalMin, channelCheckHours, reviewEveryDays: review.days, discoveryEveryDays }
  return { status: { k, level, reason, awayDays, effective }, localPace, feedbackWakeHours, windowHours, review }
}
