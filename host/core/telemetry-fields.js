// Telemetry payload allowlists. This module only constructs fields; it never
// sends or persists telemetry.
import { TRIGGERS, ACTIONS, URGENCIES, ACCEPTED_DOWN_REASONS, normalizeDownReason, CLOSE_REASONS } from './events.js'
import { ICON_NAMES } from './icon-names.generated.js'
import { brandSlugs } from '../icon-assets.js'
import { SEND_BUCKETS, DETAIL_BUCKETS } from './feedback-fields.js'

const ITEM_ORIGINS = Object.freeze(['user', 'report', 'feedback', 'discovery', 'schedule', 'review', 'unknown'])
const CHANNEL_KINDS = Object.freeze(['machine', 'conversation', 'custom', 'unknown'])
const TOOL_SCOPES = Object.freeze(['all', 'none', 'limited', 'unknown'])
const ITEM_KINDS = Object.freeze(['reminder', 'discovery', 'unknown'])
const ITEM_OUTCOMES = Object.freeze(['clicked', 'skipped', 'not_interested', 'anchor_closed', 'closed_by_agent', 'closed_by_user', 'workspace_removed', 'late_send', 'unknown'])
export const SENT_DELAYS = Object.freeze(SEND_BUCKETS.map(([, name]) => name))
export const DETAIL_TIMES = Object.freeze(DETAIL_BUCKETS.map(([, name]) => name))
const ITEM_STATUS_REASONS = Object.freeze(['anchor-closed', 'closed-by-agent', 'closed-by-user', 'workspace-removed', 'not-interested', 'unknown'])
const LINK_TYPES = Object.freeze(['http', 'dsh', 'none', 'unknown'])
const ITEM_SCOPES = Object.freeze(['global', 'workspace', 'unknown'])
const ENABLED_BY = Object.freeze(['user', 'agent', 'unknown'])
const COMMAND_CLASSES = Object.freeze([
  'git', 'gh', 'bili', 'node', 'python', 'npm', 'pnpm', 'yarn', 'docker',
  'curl', 'wget', 'ls', 'cat', 'grep', 'rg', 'find', 'wacli', 'gcloud', 'sh', 'bash', 'pwsh', 'powershell', 'rm', 'mv', 'cp', 'sed', 'jq', 'other', 'unknown',
])
const TOOL_FAMILIES = [...COMMAND_CLASSES, 'dsh', 'filesystem', 'shell', 'web', 'browser', 'schedule', 'email', 'py', 'google_drive', 'onenote', 'mnemon', 'moodle', 'vault']
const iconNames = new Set(ICON_NAMES)
const isKnownIcon = (value) => {
  if (typeof value !== 'string') return false
  if (iconNames.has(value)) return true
  if (!value.startsWith('brand:')) return false
  return brandSlugs().includes(value.slice(6))
}

const oneOf = (value, values, fallback = 'unknown') => typeof value === 'string' && values.includes(value) ? value : fallback
const count = (value) => Number.isFinite(value) && value >= 0 ? Math.min(Math.floor(value), 1_000_000) : 0
export function dayBucket(value) {
  if (['0', '1', '2_3', '4_7', '8_plus', 'unknown'].includes(value)) return value
  if (!Number.isFinite(value) || value < 0) return 'unknown'
  const days = Math.floor(value)
  if (days === 0) return '0'
  if (days === 1) return '1'
  if (days <= 3) return '2_3'
  if (days <= 7) return '4_7'
  return '8_plus'
}
const bool = (value) => value === true
const obj = (value) => value && typeof value === 'object' && !Array.isArray(value) ? value : {}
const icon = (value) => value === 'other' || value === 'unknown' ? value : isKnownIcon(value) ? value : 'unknown'
const family = (value) => {
  if (typeof value !== 'string') return 'unknown'
  const command = value.trim().split(/\s+/u)[0].split(/[\\/]/u).at(-1)?.toLowerCase().replace(/\.exe$/u, '')
  if (['python', 'python3', 'python3.11', 'python3.12', 'python3.13', 'py'].includes(command)) return 'py'
  if (command === 'node') return 'shell'
  return TOOL_FAMILIES.find(name => command === name || command?.startsWith(`${name}_`)) ?? 'other'
}
const titleLinkType = (title) => {
  if (typeof title !== 'string') return 'unknown'
  if (/\]\(dsh:\/\/session\//u.test(title)) return 'dsh'
  if (/\]\(https?:\/\//u.test(title)) return 'http'
  return 'none'
}

/** Rebuild the public item telemetry fields from a saved event. */
export function itemFields(event, channel, observation = {}, now = Date.now()) {
  const e = obj(event), c = obj(channel), o = obj(observation)
  const outcome = eventOutcome(e)
  const sentValid = o.sent === true
    && Number.isSafeInteger(o.sent_chars_added) && o.sent_chars_added >= 0
    && Number.isSafeInteger(o.sent_chars_removed) && o.sent_chars_removed >= 0
  const result = {
    kind: oneOf(e.kind ?? 'reminder', ITEM_KINDS),
    trigger: oneOf(e.trigger, TRIGGERS),
    action: oneOf(e.action, ACTIONS),
    urgency: oneOf(e.urgency, URGENCIES),
    downReason: oneOf(normalizeDownReason(e.downReason), ACCEPTED_DOWN_REASONS),
    icon: icon(e.icon),
    origin: oneOf(e.origin, ITEM_ORIGINS),
    channelKind: oneOf(c.builtin, CHANNEL_KINDS, channel && c.builtin == null ? 'custom' : 'unknown'),
    scope: oneOf(o.scope, ITEM_SCOPES),
    crossWorkspace: bool(e.pushGlobal),
    hasAnchor: Boolean(e.anchor),
    linkType: titleLinkType(e.title),
    seen: bool(o.seenAt != null || o.seen),
    seen_count: count(o.seenCount),
    link_click: bool(o.linkClick),
    from_lead: bool(o.fromLead),
    recreated: bool(o.recreated),
    detail_time: oneOf(o.detail_time, DETAIL_TIMES, 'none'),
    shownDays: dayBucket(o.shownDays ?? 0),
    outcome,
    sent_after_click: bool(o.sent),
    sent_delay: o.sent === true ? oneOf(o.sent_delay, SENT_DELAYS) : 'not_sent',
    statusReason: oneOf(e.statusReason, ITEM_STATUS_REASONS),
    close_reason: e.status === 'invalid' && e.statusReason === 'closed-by-agent'
      ? oneOf(e.closeReason, CLOSE_REASONS)
      : 'unknown',
    sent_chars_added: sentValid ? o.sent_chars_added : 'unknown',
    sent_chars_removed: sentValid ? o.sent_chars_removed : 'unknown',
    ageDays: dayBucket(e.createdAt == null ? 0 : ((e.statusAt ?? now) - e.createdAt) / 86_400_000),
    verified_days: dayBucket(((e.statusAt ?? now) - e.verifiedAt) / 86_400_000),
  }
  return itemWhitelist(result)
}

/** Final storage-boundary whitelist: never forwards extra keys or raw strings. */
export function itemWhitelist(row) {
  const r = obj(row)
  return {
    kind: oneOf(r.kind, ITEM_KINDS), trigger: oneOf(r.trigger, TRIGGERS),
    action: oneOf(r.action, ACTIONS), urgency: oneOf(r.urgency, URGENCIES),
    downReason: oneOf(normalizeDownReason(r.downReason), ACCEPTED_DOWN_REASONS), icon: icon(r.icon),
    origin: oneOf(r.origin, ITEM_ORIGINS), channelKind: oneOf(r.channelKind, CHANNEL_KINDS),
    scope: oneOf(r.scope, ITEM_SCOPES), crossWorkspace: bool(r.crossWorkspace),
    hasAnchor: bool(r.hasAnchor), linkType: oneOf(r.linkType, LINK_TYPES),
    seen: bool(r.seen), seen_count: count(r.seen_count), link_click: bool(r.link_click),
    from_lead: bool(r.from_lead), recreated: bool(r.recreated),
    detail_time: oneOf(r.detail_time, [...DETAIL_TIMES, 'none'], 'none'), shownDays: dayBucket(r.shownDays),
    outcome: oneOf(r.outcome, ITEM_OUTCOMES), sent_after_click: typeof r.sent_after_click === 'boolean' ? r.sent_after_click : false,
    sent_delay: oneOf(r.sent_delay, [...SENT_DELAYS, 'not_sent'], 'not_sent'),
    statusReason: oneOf(r.statusReason, ITEM_STATUS_REASONS), ageDays: dayBucket(r.ageDays),
    close_reason: r.outcome === 'closed_by_agent' && r.statusReason === 'closed-by-agent' ? oneOf(r.close_reason, CLOSE_REASONS) : 'unknown',
    verified_days: dayBucket(r.verified_days),
    sent_chars_added: Number.isSafeInteger(r.sent_chars_added) && r.sent_chars_added >= 0 ? r.sent_chars_added : 'unknown',
    sent_chars_removed: Number.isSafeInteger(r.sent_chars_removed) && r.sent_chars_removed >= 0 ? r.sent_chars_removed : 'unknown',
  }
}

/** Normalize status/reason into the fixed daily outcome enum. */
function eventOutcome(event) {
  if (event.status === 'clicked') return 'clicked'
  if (event.status === 'skipped') return event.statusReason === 'not-interested' ? 'not_interested' : event.statusReason == null ? 'skipped' : 'unknown'
  if (event.status === 'invalid') {
    const reasons = {
      'anchor-closed': 'anchor_closed',
      'closed-by-agent': 'closed_by_agent',
      'closed-by-user': 'closed_by_user',
      'workspace-removed': 'workspace_removed',
    }
    return reasons[event.statusReason] ?? 'unknown'
  }
  if (event.status === 'active') return 'unknown'
  if (event.status === 'late_send') return 'late_send'
  return 'unknown'
}

/** Map an arbitrary command to a coarse, fixed public class. */
export function commandClass(command) {
  if (typeof command !== 'string' || !command.trim()) return 'unknown'
  const base = command.trim().split(/\s+/u)[0].split(/[\\/]/u).at(-1)?.toLowerCase()
  const normalized = base?.replace(/\.exe$/u, '')
  if (['python3', 'python3.11', 'python3.12', 'python3.13', 'py'].includes(normalized)) return 'python'
  return oneOf(normalized, COMMAND_CLASSES, 'other')
}

/** Explicit channel summary mapping; counts are bounded non-negative integers. */
export function channelFields(channel, { reports = 0, items = 0, failures = 0, quietReports = 0 } = {}) {
  const c = obj(channel)
  return channelWhitelist({
    kind: c.builtin ?? 'custom',
    icon: c.icon,
    scope: c.tools === null ? 'all' : Array.isArray(c.tools) && c.tools.length ? 'limited' : Array.isArray(c.tools) ? 'none' : 'unknown',
    enabled: c.enabled,
    enabledBy: c.enabledBy,
    hasScripts: Array.isArray(c.scripts) && c.scripts.length > 0,
    shell: c.shell,
    quiet_reports: quietReports,
    toolFamilies: [
      ...(Array.isArray(c.tools) ? c.tools.map(family) : []),
      ...(Array.isArray(c.scripts) ? c.scripts.map((s) => Array.isArray(s?.argv) ? family(s.argv[0]) : 'unknown') : []),
    ],
    reports, items, failures,
  })
}

/** Final storage-boundary whitelist for channel counters/classifications. */
export function channelWhitelist(row) {
  const r = obj(row)
  return {
    kind: oneOf(r.kind, CHANNEL_KINDS),
    icon: icon(r.icon),
    scope: oneOf(r.scope, TOOL_SCOPES),
    enabled: bool(r.enabled),
    enabledBy: oneOf(r.enabledBy, ENABLED_BY),
    hasScripts: bool(r.hasScripts),
    shell: bool(r.shell),
    quiet_reports: count(r.quiet_reports),
    reports: count(r.reports), items: count(r.items), failures: count(r.failures),
    toolFamilies: Array.isArray(r.toolFamilies) ? [...new Set(r.toolFamilies.map((x) => oneOf(x, TOOL_FAMILIES)))].sort() : [],
  }
}

export const TELEMETRY_COMMAND_CLASSES = COMMAND_CLASSES
