// Inline links inside suggestion titles (REVISION-4): a title may contain any number of
// `[text](https://…)` web links and `[text](dsh://session/<sessionId>)` conversation links;
// nothing else is markdown. Pure: covered by node:test.
//
// Conversation links open a DSH conversation (ui-workspace openSession). DSH exposes no public
// "jump to a turn" API, so they stop at the conversation level.

// Angle-delimited paths may contain spaces and parentheses. Consume a balanced
// pair in bare destinations too, so e.g. javascript:alert(1) leaves no stray ')'.
const LINK = /\[([^\]\n]+)\]\((<[^>\n]+>|(?:[^()\n]|\([^()\n]*\))+)\)/g

/** Only absolute http(s) URLs become links; anything else stays literal text. */
export function safeUrl(raw) {
  if (typeof raw !== 'string' || !/^https?:\/\//i.test(raw)) return null
  try {
    const url = new URL(raw)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

const SESSION_LINK = /^dsh:\/\/session\/([A-Za-z0-9_-]{1,128})$/

/** Session id of a `dsh://session/<id>` target, or null (bad scheme, path or id). */
export function sessionLinkId(raw) {
  if (typeof raw !== 'string') return null
  return SESSION_LINK.exec(raw)?.[1] ?? null
}

/**
 * Split a title into text and link segments, in order. Adjacent text is merged.
 * @param {unknown} title
 * @returns {({type:'text', text:string} | {type:'link', text:string, url:string} | {type:'session', text:string, sessionId:string})[]}
 */
export function parseInlineLinks(title) {
  const source = typeof title === 'string' ? title : ''
  const out = []
  const pushText = (text) => {
    if (!text) return
    const last = out[out.length - 1]
    if (last && last.type === 'text') last.text += text
    else out.push({ type: 'text', text })
  }
  let index = 0
  for (const match of source.matchAll(LINK)) {
    pushText(source.slice(index, match.index))
    const text = match[1].trim()
    const sessionId = sessionLinkId(match[2])
    const url = sessionId || /\s/.test(match[2]) ? null : safeUrl(match[2])
    if (text && sessionId) out.push({ type: 'session', text, sessionId })
    else if (text && url) out.push({ type: 'link', text, url })
    else pushText(text || match[0])
    index = match.index + match[0].length
  }
  pushText(source.slice(index))
  return out
}

/** The title as read aloud / measured: link markup replaced by its visible text. */
export function plainTitle(title) {
  return parseInlineLinks(title).map(segment => segment.text).join('')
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
