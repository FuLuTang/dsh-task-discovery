// Shared by Host validation and the dock. Keep original targets alongside navigation values.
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
 * @returns {({type:'text', text:string} | {type:'link', text:string, raw:string, url:string} | {type:'session', text:string, raw:string, sessionId:string})[]}
 */
export function tokenizeTitle(title) {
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
    const raw = match[2]
    const sessionId = sessionLinkId(raw)
    const url = sessionId || /\s/.test(raw) ? null : safeUrl(raw)
    if (text && sessionId) out.push({ type: 'session', text, raw, sessionId })
    else if (text && url) out.push({ type: 'link', text, raw, url })
    // Invalid targets show just the label; blank labels leave the markup visible.
    else pushText(text || match[0])
    index = match.index + match[0].length
  }
  pushText(source.slice(index))
  return out
}

/** The title as read aloud / measured: link markup replaced by its visible text. */
export function plainTitle(title) {
  return tokenizeTitle(title).map(segment => segment.text).join('')
}
