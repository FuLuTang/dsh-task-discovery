// Readable text for the management page: Markdown links shown as their text, and the change
// log's machine summaries (host/ops.js writes "type=dedicated", "4085 chars", "<uuid>: …")
// turned into a short sentence. The shapes matched here are the Host's own fixed log formats,
// not model output. Pure: covered by node:test.

const MD_LINK = /\[([^\]\n]+)\]\(([^)\s]+)\)/g
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi

/** `[text](target)` → text, for any target (web, dsh://session/…, anything else). */
export function linksAsText(text) {
  return typeof text === 'string' ? text.replace(MD_LINK, (_, label) => label.trim()) : ''
}

/** Remove ids (UUIDs, `session-…` ids) and the separators they leave behind. */
function dropIds(text) {
  return text
    .replace(/\bsession-[A-Za-z0-9_-]{6,}\b/g, '')
    .replace(UUID, '')
    .replace(/^\s*[:：,，]\s*/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/**
 * One change-log entry as a short sentence.
 * @param {{target?:string, action?:string, summary?:string}} entry
 * @param {(key:string, params?:object)=>string} t
 * @returns {string}
 */
export function logSummaryText(entry, t) {
  const raw = linksAsText(String(entry?.summary ?? '')).trim()
  const target = entry?.target
  let m
  if (target === 'workspace') {
    if ((m = /^type=(\w+)$/.exec(raw))) return t('log.sum.wsType', { type: knownOr(t, `ws.type.${m[1]}`, m[1]) })
    if (raw === 'workspace discovered') return t('log.sum.wsFound')
    if (raw === 'workspace removed from DSH') return t('log.sum.wsGone')
  }
  if (target === 'notes') {
    if ((m = /^section "(.*)" \w+, \d+ chars$/.exec(raw))) return t('log.sum.notesSection', { section: m[1] })
    if ((m = /^(\d+) chars$/.exec(raw))) return t('log.sum.notes', { count: Number(m[1]) })
  }
  if ((m = /^changed (.+)$/.exec(raw)) && (target === 'channel' || target === 'config')) {
    return m[1] === 'nothing' ? t('log.sum.unchanged') : t('log.sum.changed', { keys: m[1] })
  }
  if (target === 'event') {
    if ((m = /^[^:]{1,80}: (\d+) items(?:, moved .*)?$/.exec(raw))) return t('log.sum.reorder', { count: Number(m[1]) })
    // "<scope or reason>: title" (create, close) — the scope / reason is an id or a code word.
    if ((entry.action === 'create' || entry.action === 'close') && (m = /^(?:same anchor|[A-Za-z0-9_.-]{1,64}): ([\s\S]+)$/.exec(raw))) return dropIds(m[1]) || '—'
  }
  if (target === 'lead') {
    if ((m = /^(?:\w+ -> \w+|event \S+): ([\s\S]+)$/.exec(raw))) return dropIds(m[1]) || '—'
  }
  if (target === 'config' && /^main conversation \S+$/.test(raw)) return t('log.sum.mainCreated')
  if (target === 'channel' && raw === 'built-in conversation channel') return t('log.sum.builtinChannel')
  return dropIds(raw) || '—'
}

function knownOr(t, key, fallback) {
  const text = t(key)
  return text && text !== key ? text : fallback
}
