// What a channel card shows (REVISION-4). Pure: covered by test/client-channel-card.test.js.

import { channelDisplayName } from '../i18n/channel-name.js'

const SESSION_STATES = new Set(['ok', 'archived', 'missing', 'none'])

/**
 * @param {object} channel - channel view from GET /channels.
 * @param {((key:string) => string)|null} [t] - to translate the built-in channel's default name.
 * @returns {{
 *   enabled: boolean, manual: boolean, canDelete: boolean, builtin: boolean,
 *   sessionState: 'ok'|'archived'|'missing'|'none'|'unknown', failing: 'none'|'once'|'streak',
 *   title: string,
 * }}
 */
export function channelCard(channel, t = null) {
  const raw = channel?.session?.state
  const sessionState = SESSION_STATES.has(raw) ? raw : 'unknown'
  const streak = Number(channel?.failStreak) || 0
  const builtin = channel?.builtin === 'conversation'
  return {
    enabled: channel?.enabled !== false,
    // "Manual" marks a switch the user flipped in this page; the main agent sees the same mark.
    manual: channel?.enabledBy === 'user',
    canDelete: !builtin,
    builtin,
    sessionState,
    failing: streak >= 2 ? 'streak' : streak === 1 ? 'once' : 'none',
    // The built-in conversation channel's default English name follows the interface language.
    title: String((t ? channelDisplayName(channel, t) : channel?.name) || channel?.title || channel?.id || ''),
  }
}

/** Dictionary keys of the consequences listed in the delete confirmation, in order. */
export const DELETE_CONSEQUENCES = Object.freeze([
  'ch.deleteConfirm.stop',
  'ch.deleteConfirm.files',
  'ch.deleteConfirm.final',
])

/**
 * What to tell the user after DELETE /channels/:id ({ok, archived, filesRemoved}).
 * Older hosts answer { ok: true } only: treat that as complete.
 * @returns {null | 'notArchived' | 'filesKept' | 'bothKept'} null = everything done.
 */
export function deleteOutcome(res) {
  const archived = res?.archived !== false
  const files = res?.filesRemoved !== false
  if (archived && files) return null
  if (!archived && !files) return 'bothKept'
  return archived ? 'filesKept' : 'notArchived'
}

/**
 * Focus after deleting a card moves only when it would otherwise be lost: the active element is
 * inside the deleted card, or nothing is focused (document.body / null).
 */
export function shouldRefocusAfterDelete(active, card) {
  if (!active || active === active.ownerDocument?.body || active.tagName === 'BODY') return true
  return !!card && typeof card.contains === 'function' && card.contains(active)
}

/** Channels whose conversation exists (ok / archived): a new main conversation takes them over. */
export function takeoverCountOf(channels) {
  if (!Array.isArray(channels)) return 0
  return channels.filter(c => c?.session?.state === 'ok' || c?.session?.state === 'archived').length
}

/**
 * The one short status line of a channel row: quiet when all is well, loud when not.
 * Priority: failed check > waiting suggestions-to-be > conversation gone > normal / never checked.
 * A switched-off channel shows no line (its "Off" tag says it all).
 * @param {object} channel - channel view from GET /channels.
 * @returns {null | {tone:'error'|'pending'|'warn'|'ok'|'idle', key:string, params:object, at?:number|null}}
 *   `at`: time to format as relative and pass as params.time.
 */
export function channelStatus(channel) {
  if (channel?.enabled === false) return null
  let latest = null
  for (const s of channel?.scripts ?? []) {
    if (Number.isFinite(s?.lastRunAt) && (!latest || s.lastRunAt > latest.lastRunAt)) latest = s
  }
  const streak = Number(channel?.failStreak) || 0
  const error = latest?.lastError ? String(latest.lastError) : null
  if (error || streak > 0) {
    return streak >= 2
      ? { tone: 'error', key: 'ch.state.failStreak', params: { count: streak, error: error ?? '' } }
      : { tone: 'error', key: error ? 'ch.state.failed' : 'ch.state.failedNoText', params: { error: error ?? '' } }
  }
  const pending = Number(channel?.pendingCount) || 0
  if (pending > 0) return { tone: 'pending', key: 'ch.state.pending', params: { count: pending } }
  const session = channel?.session?.state
  if (session === 'archived' || session === 'missing') return { tone: 'warn', key: `ch.session.${session}`, params: {} }
  const at = Math.max(latest?.lastRunAt ?? -Infinity, Number.isFinite(channel?.lastWakeAt) ? channel.lastWakeAt : -Infinity)
  if (!Number.isFinite(at)) return { tone: 'idle', key: 'ch.state.never', params: {} }
  return { tone: 'ok', key: channel?.builtin === 'conversation' ? 'ch.state.okConversation' : 'ch.state.ok', params: {}, at }
}
