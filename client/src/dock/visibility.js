// Which presentation the dock renders. Pure: covered by test/client-visibility.test.js.

/**
 * @param {object} input
 * @param {boolean} input.subagent - the session is a subagent conversation (right-hand pane).
 * @param {string} input.phase - InputState.phase; anything but 'plain' is a non-ordinary composer.
 * @param {boolean} input.draftEmpty - no text (whitespace ignored) and no attachments.
 * @param {boolean} input.blank - the session has no turns yet (new-conversation page).
 * @param {'loading'|'ready'|'error'} input.status - feed status.
 * @param {string|null} input.state - ItemsResponse.state when loaded.
 * @param {number} input.itemCount - visible items after local hiding.
 * @returns {'hidden'|'hint'|'stack'|'row'} - 'hint' is the hint alone (no items).
 */
export function dockMode({ subagent, phase, draftEmpty, blank, status, state, itemCount }) {
  if (subagent) return 'hidden'
  if (phase !== 'plain') return 'hidden'
  if (!draftEmpty) return 'hidden'
  if (status !== 'ready') return 'hidden'
  if (state === 'disabled') return 'hidden'
  // The queue belongs to the plugin, not to the main conversation (REVISION-3 §9): items show
  // whatever the state, as long as the Host returns them.
  if (itemCount > 0) return blank ? 'stack' : 'row'
  if (needsHint(state)) return blank ? 'hint' : 'hidden'
  return 'hidden'
}

const needsHint = state => state === 'unconfigured' || state === 'error'

/**
 * Whether the one-line setup hint also shows under the items: only on the new-conversation
 * page, only when the plugin is not ok, and only when there are items (otherwise dockMode
 * already renders the hint alone). Existing conversations never show the hint.
 * @param {{blank:boolean, state:string|null, itemCount:number}} input
 */
export function hintBelowItems({ blank, state, itemCount }) {
  return !!blank && itemCount > 0 && needsHint(state)
}

/**
 * Draft emptiness as the dock understands it.
 * @param {{draft?: string, attachmentIds?: readonly unknown[]}|undefined} input
 */
export function isDraftEmpty(input) {
  if (!input) return true
  const text = typeof input.draft === 'string' ? input.draft : ''
  const attachments = Array.isArray(input.attachmentIds) ? input.attachmentIds.length : 0
  return text.trim() === '' && attachments === 0
}

/**
 * Request ids of the session's accepted local submissions (SessionSnapshot.pendingSubmissions).
 * Only prompts the Host accepted from this browser appear there (composer send, queue, steer);
 * turns the plugin or an agent starts have no such echo.
 * @param {{pendingSubmissions?: readonly {requestId:string}[]}|undefined} session
 * @returns {string} newline-joined ids (a stable string for selector equality)
 */
export function submissionIds(session) {
  const list = Array.isArray(session?.pendingSubmissions) ? session.pendingSubmissions : []
  return list.map(item => item?.requestId).filter(id => typeof id === 'string').join('\n')
}

/**
 * Whether the user sent a message in this conversation since the dock mounted: a request id that
 * was not in the baseline taken at mount (REVISION-4). Only this front-end state remembers it, so
 * switching conversations or reloading shows the bar again.
 * @param {string} baseline - submissionIds at mount.
 * @param {string} current - submissionIds now.
 */
export function sentSince(baseline, current) {
  if (!current) return false
  const known = new Set(baseline ? baseline.split('\n') : [])
  return current.split('\n').some(id => !known.has(id))
}

/** A remount within this window after an unmount while hidden keeps the bar hidden. */
export const REMOUNT_GRACE_MS = 1500
const hiddenAtUnmount = new Map()

/** Record that a dock for this session unmounted while hidden after a send. */
export function rememberHidden(sessionId, now) {
  if (sessionId) hiddenAtUnmount.set(sessionId, now)
}

/**
 * Whether a dock mounting now for this session should start hidden: only if one unmounted
 * hidden within REMOUNT_GRACE_MS (a remount, not the user coming back). Consumes the record.
 */
export function recentlyHidden(sessionId, now) {
  const at = hiddenAtUnmount.get(sessionId)
  hiddenAtUnmount.delete(sessionId)
  return at !== undefined && now - at <= REMOUNT_GRACE_MS
}
