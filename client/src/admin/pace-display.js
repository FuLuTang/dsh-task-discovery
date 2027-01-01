// Host intervals are already adjusted per channel. The budget slowdown changes
// future waiting time, not the intervals themselves.
function intervals(e, locale, t) {
  if (!e) return []
  const fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
  const rows = []
  function add(label, interval, unit = 'unit.hour') {
    const values = Array.isArray(interval) ? interval : [interval]
    if (!values.length || !values.every(v => Number.isFinite(v) && v >= 0)) return
    const text = [...new Set(values.map(v => fmt.format(v)))].join('–')
    rows.push([label, values.every(v => v === 0) ? t('telemetry.off') : text, values.every(v => v === 0) ? '' : ` ${t(unit)}`])
  }
  add('pace.main', e.mainWakeHours)
  add('pace.review', e.reviewEveryHours)
  add('pace.discovery', e.discoveryEveryHours)
  add('pace.check', e.scriptIntervalRangeMin, 'unit.min')
  add('pace.pending', e.channelPendingRangeHours)
  add('pace.quiet', e.channelQuietRangeHours)
  return rows
}

// Compare only Host predictions. Preset values are not effective intervals;
// never reconstruct the scheduler's estimates in the browser.
export function pacePreview(pace, trial, locale, t) {
  const next = pace?.preview?.[trial]
  if (!next || !pace.effective) return []
  const current = new Map(intervals(pace.effective, locale, t).map(([key, text, unit]) => [key, { text, unit }]))
  return intervals(next, locale, t).filter(([key]) => current.has(key)).map(([key, text, unit]) => {
    const from = current.get(key)
    return [key, from.text + (unit === from.unit ? '' : from.unit), text + unit]
  })
}

export function paceRows(status, locale, t) {
  const e = status.pace?.effective ?? status.effective
  if (!e) return []
  return intervals(e, locale, t).map(([key, text, unit]) => [key, text + unit])
}

export function checksSlowed(status) {
  const multiplier = (status.pace?.effective ?? status.effective)?.paceMultiplier
  return Number.isFinite(multiplier) && multiplier > 1
}

// Channel curves are independent. Never substitute global settings for missing readings.
export function channelIntervals(channel, locale, t) {
  const fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
  return [['wall.interval', channel.effectiveScriptMin, 'unit.min'], ['wall.wake', channel.effectiveWakeHours, 'unit.hour']]
    .filter(([, value]) => Number.isFinite(value) && value >= 0)
    .map(([key, value, unit]) => [key, value === 0 ? t('telemetry.off') : `${fmt.format(value)} ${t(unit)}`])
}
