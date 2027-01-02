// Scales for the 30-day usage chart. Pure: covered by node:test.
//
// Assumption (see docs/client-notes.md): inputTokens excludes cache hits, so the three
// series stack without double counting. Flip INPUT_INCLUDES_CACHE if the Host reports
// inputTokens as the total prompt size.

export const INPUT_INCLUDES_CACHE = false

export const SERIES = Object.freeze(['input', 'output', 'cache'])

// Match host/core/budget.js without importing its Node-only dependencies.
export const LAYERS = ['output', 'cache', 'input']
export function usageLayers(row) {
  const { output, cache, input } = splitDay(row)
  const layers = [
    { key: 'output', tokens: output, units: output * 5 },
    { key: 'cache', tokens: cache, units: cache / 20 },
    // splitDay includes writes in the input layer already.
    { key: 'input', tokens: input, units: input + (row.cacheWriteTokens ?? 0) / 4 },
  ]
  if (Math.round(row.used * 20) !== output * 100 + cache + input * 20 + (row.cacheWriteTokens ?? 0) * 5) return [{ key: 'total', units: row.used }]
  return layers
}

export const usageMetric = { label: 'usage.units', read: row => row.used }

export function usageSeries(rows, period, metric = usageMetric) {
  const days = rows.slice(-period).map(row => ({ ...row, value: metric.read(row) }))
  const total = days.reduce((sum, day) => sum + day.value, 0)
  const peak = Math.max(0, ...days.map(day => day.value))
  return { days, peak, total, average: days.length ? total / days.length : 0 }
}

/** Round up to 1, 2 or 5 × 10^k so axis labels stay readable. */
export function niceMax(value) {
  if (!(value > 0)) return 1
  const exp = 10 ** Math.floor(Math.log10(value))
  for (const step of [1, 2, 5, 10]) {
    if (value <= step * exp) return step * exp
  }
  return 10 * exp
}

/** Per-day values of each series. */
export function splitDay(day) {
  const cache = Math.max(0, Number(day.cacheReadTokens) || 0)
  const rawInput = Math.max(0, Number(day.inputTokens) || 0) + (day.cacheWriteTokens ?? 0)
  const input = INPUT_INCLUDES_CACHE ? Math.max(0, rawInput - cache) : rawInput
  const output = Math.max(0, Number(day.outputTokens) || 0)
  return { input, output, cache, calls: Math.max(0, Number(day.calls) || 0) }
}

/**
 * Bar geometry, bottom-up stacking input → output → cache.
 * @param {{date:string, calls:number, inputTokens:number, outputTokens:number, cacheReadTokens:number}[]} days
 * @param {number} height - plot height in px.
 * @returns {{max:number, empty:boolean, bars:{date:string, total:number, calls:number,
 *   values:{input:number,output:number,cache:number}, segments:{key:string, y:number, h:number}[]}[]}}
 */
export function usageBars(days, height) {
  const split = days.map(day => ({ date: day.date, ...splitDay(day) }))
  const peak = split.reduce((m, d) => Math.max(m, d.input + d.output + d.cache), 0)
  const max = niceMax(peak)
  const bars = split.map((d) => {
    let y = height
    const segments = []
    for (const key of SERIES) {
      const h = (d[key] / max) * height
      if (h <= 0) continue
      y -= h
      segments.push({ key, y, h })
    }
    return {
      date: d.date,
      total: d.input + d.output + d.cache,
      calls: d.calls,
      values: { input: d.input, output: d.output, cache: d.cache },
      segments,
    }
  })
  return { max, empty: peak === 0, bars }
}

/** Fraction of today's limit used, clamped to [0, 1]; a non-positive limit counts as full. */
export function usageRatio(calls, limit) {
  if (!(limit > 0)) return 1
  return Math.min(1, Math.max(0, calls / limit))
}
