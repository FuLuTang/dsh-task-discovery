// Command allowlist (GET/POST/DELETE /cli-rules, CONTRACT "命令白名单"). Pure helpers:
// covered by test/client-cli-rules.test.js.
import { CLI_ERRORS, checkPattern, hasRuleReason } from '../../../host/core/cli-pattern.js'

const errorKeys = new Map(Object.entries(CLI_ERRORS).map(([key, code]) => [code, `cli.err.${key}`]))

/** Display order: what the main conversation added first (the user checks those afterwards). */
export const CLI_SOURCES = Object.freeze(['agent', 'user', 'builtin'])

/** Patterns longer than this start folded to one line. */
export const LONG_PATTERN = 72

/**
 * Rules grouped by source in CLI_SOURCES order, newest first inside a group. Unknown sources
 * are shown with the user's (they can be deleted like any other rule).
 * @param {{id:string, pattern:string, source:string, reason?:string, addedAt?:number}[]} rules
 * @returns {{source:string, rules:object[]}[]} groups that have rules
 */
export function groupCliRules(rules) {
  const groups = new Map(CLI_SOURCES.map(source => [source, []]))
  for (const rule of Array.isArray(rules) ? rules : []) {
    if (!rule || typeof rule.id !== 'string' || typeof rule.pattern !== 'string') continue
    const source = groups.has(rule.source) ? rule.source : 'user'
    groups.get(source).push(rule)
  }
  return CLI_SOURCES
    .map(source => ({ source, rules: groups.get(source).sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0)) }))
    .filter(group => group.rules.length > 0)
}

/** Counts per source, for the filter. */
export function cliCounts(groups) {
  const counts = { all: 0, agent: 0, user: 0, builtin: 0 }
  for (const group of groups) {
    counts[group.source] += group.rules.length
    counts.all += group.rules.length
  }
  return counts
}

/** Groups shown for a filter ('all' or one source). */
export function filterCliGroups(groups, filter) {
  return filter === 'all' ? groups : groups.filter(group => group.source === filter)
}

/**
 * Local check before sending (the Host checks again and has the final word).
 * @returns {null | 'cli.err.patternEmpty' | 'cli.err.reasonEmpty' | 'cli.err.patternLong' | 'cli.err.patternInvalid'}
 */
export function checkCliDraft({ pattern, reason }) {
  const checked = checkPattern(pattern)
  if (!checked.ok) return errorKeys.get(checked.reasonCode)
  if (!hasRuleReason(reason)) return 'cli.err.reasonEmpty'
  return null
}

/**
 * The Host's refusal (host/core/cli-allow.js validateRulePattern, host/ops.js addCliRuleOp) as a
 * dictionary key; the Host's own message stays available as `detail`.
 * @param {{code?:string, message?:string, details?:{reasonCode?:string}}|null} error
 * @returns {{key:string|null, detail:string}}
 */
export function cliErrorKey(error) {
  const message = typeof error?.message === 'string' ? error.message : ''
  if (error?.code === 'list-full') return { key: 'cli.err.full', detail: message }
  const code = error?.details?.reasonCode
  if (code != null) return { key: errorKeys.get(code) ?? null, detail: message }
  // Older Hosts only returned an English description.
  if (/too broad/i.test(message)) return { key: 'cli.err.patternBroad', detail: message }
  if (/invalid regular expression/i.test(message)) return { key: 'cli.err.patternInvalid', detail: message }
  if (/at most 500/i.test(message)) return { key: 'cli.err.patternLong', detail: message }
  if (/pattern must be a non-empty/i.test(message)) return { key: 'cli.err.patternEmpty', detail: message }
  if (/^reason\b/i.test(message)) return { key: 'cli.err.reasonEmpty', detail: message }
  return { key: null, detail: message }
}
