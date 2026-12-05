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
