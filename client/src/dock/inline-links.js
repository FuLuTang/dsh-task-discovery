// Inline links inside suggestion titles (REVISION-4): a title may contain any number of
// `[text](https://…)` web links and `[text](dsh://session/<sessionId>)` conversation links;
// nothing else is markdown. Pure: covered by node:test.
//
// Conversation links open a DSH conversation (ui-workspace openSession). DSH exposes no public
// "jump to a turn" API, so they stop at the conversation level.

import { tokenizeTitle } from '../../../host/core/title-links.js'
export { plainTitle, safeUrl, sessionLinkId } from '../../../host/core/title-links.js'

export function parseInlineLinks(title) {
  return tokenizeTitle(title).map(segment => {
    if (segment.type === 'text') return segment
    const { raw, ...link } = segment
    return link
  })
}

/**
 * Open a conversation link. `open` resolves to {ok, reason} (see session-open.js) or a boolean.
 * A failure is reported with its reason, never turned into a web navigation; a navigation the
 * user no longer wants ('cancelled') is silent.
 * @param {string} sessionId
 * @param {(id:string) => Promise<{ok:boolean, reason?:string}|boolean>|boolean} open
 * @param {(reason:string) => void} onFail
 * @returns {Promise<boolean>}
 */
export async function activateSessionLink(sessionId, open, onFail) {
  let result
  try {
    result = typeof open === 'function' ? await open(sessionId) : { ok: false, reason: 'failed' }
  } catch {
    result = { ok: false, reason: 'failed' }
  }
  if (typeof result === 'boolean') result = result ? { ok: true } : { ok: false, reason: 'failed' }
  if (!result?.ok && result?.reason !== 'cancelled') onFail?.(result?.reason ?? 'failed')
  return !!result?.ok
}

/**
 * Tracks conversation links being opened so a second click while the first is pending does
 * nothing. Keys are link identities (item id + segment index).
 */
export function createPendingSet() {
  const pending = new Set()
  return {
    has: key => pending.has(key),
    /** @returns {boolean} false when the key was already pending. */
    start(key) {
      if (pending.has(key)) return false
      pending.add(key)
      return true
    },
    finish: key => { pending.delete(key) },
  }
}

/** Whether the prompt box has more content than it shows (fade + focusable scrolling). */
export function promptOverflows(el) {
  return !!el && el.scrollHeight > el.clientHeight + 1
}

/** Whether there is still text below the visible part (the bottom fade shows only then). */
export function moreBelow(el) {
  return promptOverflows(el) && el.scrollHeight - el.scrollTop - el.clientHeight > 1
}
