// Checks the Host can make by itself when the main agent creates or changes
// something (CONTRACT §17). They never block: when one fires, the tool result
// carries a `reminders` list and the model decides whether to change anything.
// Pure: covered by node:test.

import { compileRule } from './cli-allow.js'

/** Added to a tool result whenever it carries reminders. */
export const REMINDERS_NOTE = 'Saved as written; these are reminders, not errors. Change it if you agree.'

/**
 * Relative-date words that soon read wrong in a suggestion that stays up for
 * days, in the eight output languages. Words of Latin or Cyrillic script match
 * as whole words (case-insensitive unless noted); CJK words match anywhere.
 * German "morgen" and Spanish "mañana" also mean "morning": a false hit is only
 * a reminder.
 */
export const RELATIVE_DATE_WORDS = Object.freeze({
  zh: ['昨天', '今天', '明天', '后天', '前天', '今早', '今晚', '明早', '明晚', '昨晚', '今日', '明日', '昨日'],
  ja: ['昨日', '今日', '明日', '明後日', '一昨日', '今夜', '今晩', '今朝', '明朝', 'きょう', 'あした', 'きのう'],
  en: ['yesterday', 'today', 'tomorrow', 'tonight', 'this morning', 'this afternoon', 'this evening'],
  de: ['gestern', 'heute', 'übermorgen', 'vorgestern'],
  es: ['ayer', 'hoy', 'mañana', 'anteayer', 'pasado mañana', 'esta noche', 'esta tarde'],
  fr: ['hier', 'demain', 'avant-hier', 'après-demain', "aujourd'hui", 'aujourd’hui', 'ce soir', 'ce matin'],
  pt: ['ontem', 'hoje', 'amanhã', 'anteontem', 'depois de amanhã', 'esta noite'],
  ru: ['вчера', 'сегодня', 'завтра', 'послезавтра', 'позавчера'],
})

const CJK = /[\u3040-\u30ff\u3400-\u9fff]/
const escapeRe = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const WORD = '[\\p{L}\\p{N}]'
const WORD_RES = Object.values(RELATIVE_DATE_WORDS).flat().filter((w) => !CJK.test(w))
  .map((w) => ({ w, re: new RegExp(`(?<!${WORD})${escapeRe(w)}(?!${WORD})`, 'iu') }))
const CJK_WORDS = Object.values(RELATIVE_DATE_WORDS).flat().filter((w) => CJK.test(w))
// German "morgen" only in lower case: "Morgen" (morning) is a noun.
const MORGEN = /(?<![\p{L}\p{N}])morgen(?![\p{L}\p{N}])/u

/** Text with markdown link targets removed (only the link text is read). @param {string} s */
const linkTextOnly = (s) => String(s ?? '').replace(/\]\([^)]*\)/g, ']')

/**
 * Relative-date words found in a text (link targets ignored), in order of the lists.
 * @param {string} text
 * @returns {string[]}
 */
export function relativeDateWords(text) {
  const s = linkTextOnly(text)
  /** @type {string[]} */
  const hits = []
  for (const w of CJK_WORDS) if (s.includes(w) && !hits.includes(w)) hits.push(w)
  for (const { w, re } of WORD_RES) {
    const m = re.exec(s)
    if (m && !hits.some((h) => h.toLowerCase() === m[0].toLowerCase())) hits.push(m[0])
  }
  const g = MORGEN.exec(s)
  if (g && !hits.includes(g[0])) hits.push(g[0])
  // A CJK hit inside a longer one (今日 inside 今日中? 明日 inside 明後日) is reported once.
  return hits.filter((h, i) => !hits.some((o, j) => j !== i && o.length > h.length && o.includes(h) && CJK.test(h)))
}

/** Link targets of a title. @param {string} title @returns {string[]} */
export function titleLinks(title) {
  return [...String(title ?? '').matchAll(/\[[^\]\n]+\]\(([^)\s]+)\)/g)].map((m) => m[1])
}

const DATE_RE = /\d{4}-\d{1,2}-\d{1,2}|\b\d{1,2}[/.-]\d{1,2}\b|\d{1,2}\s*月\s*\d{1,2}\s*日|\b\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b/i
const SOURCE_RE = /https?:\/\/|dsh:\/\/|(?:^|[\s(（"'`])(?:~|\.{0,2})\/[\w.-]|[A-Za-z]:\\|\b[\w-]*\d[\w-]*[/#:][\w-]+|#\d+|\b[a-f0-9]{7,40}\b|\b(?:id|uid|uuid|message-id|issue|pr)\s*[:=#]?\s*[\w-]{3,}|\bsession-[\w-]+/i
const SCRIPT_RE = { zh: /[\u3400-\u9fff]/, ja: /[\u3040-\u30ff\u3400-\u9fff]/, ru: /[\u0400-\u04ff]/ }

/**
 * Reminders for a suggestion being created or changed.
 * @param {{title:string, prompt:string, language?:string|null, ownSessionIds?:Iterable<string>}} args
 * @returns {string[]}
 */
export function eventReminders({ title, prompt, language = null, ownSessionIds = [] }) {
  /** @type {string[]} */
  const out = []
  const t = String(title ?? '')
  const p = String(prompt ?? '')
  const tWords = relativeDateWords(t)
  const pWords = relativeDateWords(p)
  if (tWords.length || pWords.length) {
    const where = [tWords.length ? `title (${tWords.map((w) => `"${w}"`).join(', ')})` : '', pWords.length ? `prompt (${pWords.map((w) => `"${w}"`).join(', ')})` : ''].filter(Boolean).join(' and ')
    out.push(`The ${where} looks like a relative date; a suggestion stays up for days, so prefer the weekday or the date.`)
  }
  const links = titleLinks(t)
  if (!links.length) out.push('The title has no link to where its facts live (the source, the page of the plugin it came through, a conversation in another workspace or the web address a person would open).')
  else {
    const own = new Set(ownSessionIds)
    const ownLink = (/** @type {string} */ u) => { const m = /^dsh:\/\/session\/([A-Za-z0-9_-]+)$/.exec(u); return Boolean(m && own.has(m[1])) }
    if (links.every(ownLink)) out.push('Every title link opens one of the plugin\'s own conversations (channel or main); link where the fact lives instead.')
  }
  if (!SOURCE_RE.test(p)) out.push('The prompt names no link, file path or id: say as precisely as you can where on this machine its facts came from (how they were obtained, where to find them again).')
  if (!DATE_RE.test(p)) out.push('The prompt has no date: say when its facts were verified.')
  const script = language ? /** @type {any} */ (SCRIPT_RE)[language] : null
  if (script && !script.test(linkTextOnly(t))) out.push(`The title does not look written in the output language (${language}).`)
  return out
}

/**
 * Reminders for td_channel_upsert.
 * @param {{created:boolean, body:Record<string, unknown>, channel:{enabled:boolean, tools:string[]|null, instructions:string, scripts:{argv:string[]}[]}, fileExists?:(rel:string)=>boolean|null}} args
 * @returns {string[]}
 */
export function channelReminders({ created, body, channel, fileExists }) {
  /** @type {string[]} */
  const out = []
  if (created && !String(channel.instructions ?? '').trim()) out.push('The channel has no instructions: say what it watches and what its conversation should report.')
  if (channel.tools === null) out.push('tools is null: the channel conversation receives all 200+ host tool definitions with every model call; a short list is cheaper.')
  if (fileExists) {
    const missing = []
    for (const s of channel.scripts ?? []) {
      const argv = Array.isArray(s.argv) ? s.argv : []
      const runner = String(argv[0] ?? '').split(/[\\/]/).pop()?.toLowerCase() ?? ''
      if (!/^(?:node|nodejs|python(?:3(?:\.\d+)?)?)(?:\.exe)?$/.test(runner)) continue
      const rel = argv.slice(1).find((x) => !String(x).startsWith('-'))
      if (rel && fileExists(String(rel)) === false) missing.push(String(rel))
    }
    if (missing.length) out.push(`Script file${missing.length > 1 ? 's' : ''} not found in the channel directory: ${missing.join(', ')}. Write it there before the next round.`)
  }
  const tried = ['scripts', 'instructions', 'tools', 'shell'].some((k) => body[k] !== undefined)
  if (channel.enabled && tried) out.push('Try it: td_channel_run_scripts with wake, then read the report it relays.')
  return out
}

/**
 * Reminder when td_channel_run_scripts found items without an address.
 * @param {{evaluation?:{pending?:{url?:string|null}[]}}[]} results
 * @returns {string[]}
 */
export function runScriptsReminders(results) {
  let total = 0
  let noUrl = 0
  for (const r of results ?? []) for (const p of r?.evaluation?.pending ?? []) {
    total++
    if (!p?.url) noUrl++
  }
  return noUrl ? [`${noUrl} of ${total} items carry no url: suggestions built on them cannot link to the item.`] : []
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

/** Notes length that earns a reminder (90 % of the 20000 cap). */
export const NOTES_NEAR_CAP = 18_000

/**
 * Reminders for td_notes_write.
 * @param {string} before
 * @param {string} after
 * @returns {string[]}
 */
export function notesReminders(before, after) {
  /** @type {string[]} */
  const out = []
  const a = String(after ?? '')
  const b = String(before ?? '')
  if (a.length > NOTES_NEAR_CAP) out.push(`The notes are ${a.length} of 20000 characters; keep what still matters and drop the rest.`)
  if (b.length >= 400 && a.length < b.length / 2) out.push(`The notes shrank from ${b.length} to ${a.length} characters; this call replaces them entirely, so what you left out is gone.`)
  return out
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
