// Last boundary before transport. Nothing from the store or spool is spread into a payload.
import { channelWhitelist, itemWhitelist, TELEMETRY_COMMAND_CLASSES } from './telemetry-fields.js'
import { LEAD_OUTCOMES } from './leads.js'
import { baselineWhitelist } from './telemetry-baseline.js'
import { TRIGGERS, ACTIONS } from './events.js'

export const COUNTERS = ['reserve_throttled', 'main_compactions', 'other_ws_open_failed', 'list_full_rejects', 'leads_full_hits', 'pendingRelaysDropped', 'feedbackDropped', 'guard_calls', 'guard_time', 'review_asks', 'link_clicks', 'title_link_clicks', 'clicks_new_chat', 'clicks_existing_chat']
const reviewTypes = ['regular', 'opening', 'catch_up']

export const STAGES = ['install', 'models_set', 'main_created', 'setup_success', 'setup_failed', 'first_seen', 'first_click', 'level_changed']
const origins = ['discovery', 'feedback', 'review', 'report', 'schedule', 'channel', 'ask', 'unknown']
const reasons = ['kickoff', 'first', 'periodic', 'pending', 'quiet', 'no-script', 'overview', 'feedback', 'review', 'report', 'schedule', 'ask', 'unattended', ...reviewTypes]
const failures = ['guard', 'aborted', 'error', 'user-joined']
const paceReasons = ['absent_long', 'absent_short', 'busy_engaged', 'quiet_sources', 'low_feedback', 'queue_stale', 'noisy_channels', 'steady']
const pick = (v, keys) => keys.includes(v) ? v : 'unknown'
const n = v => Number.isSafeInteger(v) && v >= 0 ? v : 0
const version = v => typeof v === 'string' && /^\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/.test(v) ? v : 'unknown'
const counts = (values, keys) => Object.fromEntries(keys.filter(k => n(values[k])).map(k => [k, n(values[k])]))
function tokenCounts(byOrigin) {
  if (!byOrigin) return {} // Older spools only counted input + output.
  const tokens = { input: 0, cache_read: 0, cache_write: 0, output: 0 }
  const tokens_by_origin = {}
  for (const origin of origins) {
    const usage = byOrigin[origin]
    if (!usage) continue
    const row = tokens_by_origin[origin] = {}
    for (const key of Object.keys(tokens)) {
      row[key] = n(usage[key])
      tokens[key] += row[key]
    }
  }
  return { tokens, tokens_by_origin }
}
const text = (value, max) => typeof value === 'string' ? [...value].slice(0, max).join('') : ''

export function turnFields(t) {
  return { at: n(t.at), origin: pick(t.origin, origins), reason: pick(t.reason, reasons), calls: n(t.calls), tools: n(t.tools), durationMs: n(t.durationMs), input: n(t.input), output: n(t.output), cache: n(t.cache), stopped: t.stopped == null ? null : pick(t.stopped, failures), produced: n(t.produced),
    cacheWrite: n(t.cacheWrite), guard: t.guard == null ? null : pick(t.guard, ['calls', 'time']), reviewAsks: n(t.reviewAsks) }
}

export function environment(d) {
  let timeZone
  try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone } catch { /* Optional system fact. */ }
  return { plugin_version: version(d.version), dsh_version: version(d.dshVersion), system: pick(d.system, ['darwin', 'linux', 'win32', 'freebsd', 'android']), language: pick(d.language, ['en', 'zh', 'fr', 'es', 'de', 'ja', 'pt', 'ru']), level: d.level === 3 ? 3 : 2,
    ...(timeZone && { time_zone: timeZone }),
    gdpr_zone: ['eea_uk_ch', 'utc_eu_lang'].includes(d.gdprZone) ? d.gdprZone : 'other' }
}

// Increment when daily field names or meanings change, independently of plugin and DSH versions.
const DAY_SCHEMA = 2

export function bundle(d, env = environment(d)) {
  const items = Object.values(d.items).map(itemWhitelist).filter(i => i.outcome !== 'unknown')
  const discoveries = items.filter(i => i.kind === 'discovery')
  const fields = {
    schema: DAY_SCHEMA,
    ...env, pace_level: n(d.pace.level), pace_reason: pick(d.pace.reason, paceReasons), away_days: n(Math.floor(d.pace.awayDays)),
    discovery_seen: n(d.discoverySeen), discovery_clicked: discoveries.filter(i => i.outcome === 'clicked').length,
    discovery_disliked: discoveries.filter(i => i.outcome === 'not_interested').length,
    calls: n(d.calls), calls_by_origin: counts(d.byOrigin, origins), ...tokenCounts(d.tokensByOrigin), guards: n(d.guards),
    budget_exhausted: d.exhausted === true, has_errors: Boolean(n(d.errors) || n(d.scriptFailures)),
    script_failures: n(d.scriptFailures), blocked_commands: counts(d.blocked, TELEMETRY_COMMAND_CLASSES), leads_closed: counts(d.leads, LEAD_OUTCOMES),
    channels: d.channels.map(channelWhitelist), items,
    ...baselineWhitelist(d.baseline), ...Object.fromEntries(COUNTERS.map(k => [k, n(d[k])])),
    review_calls: counts(d.reviewCalls ?? {}, reviewTypes), leads_added: counts(d.leadsAdded ?? {}, ['channel', 'main']), leads_open: n(d.leadsOpen),
    active_seen_unacted: n(d.seenUnacted), active_unseen_7d: n(d.unseen7d),
    active_snapshot: (d.active ?? []).map(r => ({ age: pick(r.age, ['1', '2_3', '4_7', '8_plus']), trigger: pick(r.trigger, TRIGGERS), action: pick(r.action, ACTIONS), count: n(r.count) })),
    gaps_open: n(d.gapsOpen), gaps_ready: n(d.gapsReady), gaps_offered_unseen: n(d.offeredUnseen),
    gaps: d.gaps.map(g => ({ outcome: pick(g.outcome, ['accepted', 'declined', 'resolved', 'dropped']), action: pick(g.action, ['open', 'dismiss', 'not-interested', 'timeout']), sightings_cnt: n(g.sightings_cnt), wait_days: n(g.wait_days) })),
  }
  if (d.level === 3) {
    fields.clean_status = pick(d.cleanStatus, ['no_text', 'no_model', 'error', 'invalid_json', 'invalid_output', 'success'])
    fields.turns = d.turns.map(turnFields)
    if (d.cleaned?.length) fields.texts = d.cleaned.map(r => ({ channel: text(r.channel, 256), title: text(r.title, 512), detail: text(r.detail, 160) }))
  }
  return fields
}

// Keep scalar totals on the first part only so summing daily properties stays correct.
export function batches(d, max = 512 * 1024) {
  if (typeof d.date !== 'string' || typeof d.id !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.date) || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(d.id)) throw new Error('Invalid spool identity')
  const event = (name, data, part) => ({ event: name, properties: { ...data, date: d.date, distinct_id: d.id, $insert_id: `${d.id}:${d.date}:${part}`, $process_person_profile: false, $geoip_disable: true } })
  const env = environment(d)
  const fields = bundle(d, env)
  const milestones = d.milestones.filter(m => STAGES.includes(m.stage)).map((m, i) => event('td_milestone', { ...env, stage: m.stage, ...(m.failure && { failure: pick(m.failure, failures) }) }, `stage${i}`))
  const all = [...milestones, event('td_day_bundle', fields, 0)]
  const size = value => Buffer.byteLength(JSON.stringify(value))
  if (size(all) + 128 <= max) return [all]
  const arrays = Object.entries(fields).filter(([, value]) => Array.isArray(value))
  for (const [key] of arrays) delete fields[key]
  const parts = [[...milestones, event('td_day_bundle', { ...fields, part: 0 }, 0)]]
  let bytes = size(parts[0]) + 128
  for (const [key, rows] of arrays) for (const row of rows) {
    const cost = size(row) + key.length + 8
    if (bytes + cost > max) {
      parts.push([event('td_day_bundle', { ...env, schema: DAY_SCHEMA, part: parts.length }, parts.length)])
      bytes = size(parts.at(-1)) + 128
    }
    const props = parts.at(-1).at(-1).properties
    ;(props[key] ??= []).push(row)
    bytes += cost
  }
  return parts
}
