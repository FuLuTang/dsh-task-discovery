// Small tips for the interactive parts of an item (inline links, ×), shown instead of the detail
// card while the pointer or keyboard focus is on them. Pure: covered by node:test.

/** Site name for a web link: host without "www.". */
export function siteOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' }
}

/**
 * What the tip says for an element marked with data-tip (RichTitle links, the × button).
 * @param {{dataset?:object, getAttribute?:Function}|null} el
 * @param {(key:string, params?:object)=>string} t
 * @param {(id:string)=>string|null} [sessionTitle] - the conversation's title, when the client knows it.
 * @returns {null | {kind:'link'|'session'|'skip', text:string}}
 */
export function tipFor(el, t, sessionTitle) {
  const kind = el?.dataset?.tip
  if (kind === 'link') {
    const site = siteOf(el.getAttribute?.('href') ?? '')
    return { kind, text: site ? t('tip.link', { site }) : t('tip.linkNoSite') }
  }
  if (kind === 'session') {
    const title = (sessionTitle?.(el.dataset.sessionId) ?? '').trim()
    return { kind, text: title ? t('tip.session', { title }) : t('tip.sessionNoTitle') }
  }
  if (kind === 'skip') return { kind, text: t('tip.skip') }
  return null
}

const HINT_KEY = 'td-hint:not-interested'
/**
 * Whether the touch hint ("Not interested" spelled out beside the icon) is due: only the first
 * time; marks it shown. Without storage it shows every time (harmless, brief).
 * @param {Storage|null|undefined} storage
 */
export function notInterestedHintDue(storage) {
  try {
    if (storage?.getItem(HINT_KEY)) return false
    storage?.setItem(HINT_KEY, '1')
  } catch {}
  return true
}

/**
 * Kind of a suggestion (GET /items `kind`): 'discovery' for findings an investigation verified,
 * anything else (missing, older Hosts) is a reminder.
 * @param {{kind?:unknown}} item
 * @returns {'reminder'|'discovery'}
 */
export function itemKind(item) {
  return item?.kind === 'discovery' ? 'discovery' : 'reminder'
}

/** The short title a single-row chip shows instead of the title, or null (the title, cut). */
export function chipTitle(item) {
  const text = typeof item?.shortTitle === 'string' ? item.shortTitle.trim() : ''
  return text || null
}

/** The card's own action button label (GET /items `actionLabel`), or null. */
export function actionLabel(item) {
  const text = typeof item?.actionLabel === 'string' ? item.actionLabel.trim() : ''
  return text || null
}

/**
 * The card's explanation as paragraphs: split at blank lines (single line breaks stay inside a
 * paragraph). Empty paragraphs are dropped.
 * @param {unknown} detail
 * @returns {string[]}
 */
export function detailParagraphs(detail) {
  if (typeof detail !== 'string') return []
  return detail.split(/\n[ \t]*\n+/).map(p => p.trim()).filter(Boolean)
}
