// The two checks the Host makes when the main agent changes a channel or the
// command allowlist (CONTRACT §17). They never block: when one fires, the tool
// result carries a `reminders` list and the model decides whether to change anything.
// Pure: covered by node:test.

import { compileRule } from './cli-allow.js'

/** Added to a tool result whenever it carries reminders. */
export const REMINDERS_NOTE = 'Saved as written; these are reminders, not errors. Change it if you agree.'

/**
 * Reminders for td_channel_upsert.
 * @param {{tools:string[]|null}} channel
 * @returns {string[]}
 */
export function channelReminders(channel) {
  return channel.tools === null ? ['tools is null: the channel conversation receives all 200+ host tool definitions with every model call; a short list is cheaper.'] : []
}

/** Commands that change outside state; a rule matching one is too broad. */
export const STATE_CHANGING_SAMPLES = Object.freeze([
  'git push', 'git push origin main', 'git commit -m x', 'git reset --hard', 'rm -rf /tmp/x', 'rm x', 'mv a b',
  'curl -X POST https://example.com', 'curl -d x https://example.com', 'gh api -X DELETE repos/o/r', 'gh issue close 1', 'gh pr merge 1',
])

/**
 * Reminder when a new allowlist rule matches a state-changing sample command.
 * @param {string} pattern
 * @returns {string[]}
 */
export function cliRuleReminders(pattern) {
  let re
  try {
    re = compileRule(pattern)
  } catch {
    return []
  }
  const hits = STATE_CHANGING_SAMPLES.filter((c) => re.test(c))
  return hits.length ? [`The rule also matches commands that change state: ${hits.map((c) => `"${c}"`).join(', ')}. Narrow it if that was not meant.`] : []
}

/**
 * Attach reminders to a tool result object (unchanged when there are none).
 * @template T
 * @param {T} obj
 * @param {string[]} reminders
 */
export function withReminders(obj, reminders) {
  return reminders.length ? { ...obj, reminders, remindersNote: REMINDERS_NOTE } : obj
}
