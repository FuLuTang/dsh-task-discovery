// Lead investigations (CONTRACT §23): a one-off conversation checks one lead
// against the original material on both sides and reports with
// td_investigation_report. This module holds the investigator's prompt, its
// report tool and the pure pieces around a run; agents.js creates the
// conversation and runs the turn.

import { isNonEmptyString } from './core/util.js'
import { clip } from './prompts.js'

/** @typedef {import('./tools-channel.js').ToolSpec} ToolSpec */
/** @typedef {import('./core/types.js').TdLead} TdLead */

/** Longest an investigation runs before it is stopped (minutes). */
export const INVESTIGATION_MAX_MIN = 20
/** The investigator's runaway guard allows this many times the channel limit (guardCalls). */
export const INVESTIGATION_GUARD_FACTOR = 2
export const INVESTIGATION_OUTCOMES = /** @type {const} */ (['found', 'keep', 'nothing'])
export const REPORT_TOOL_NAME = 'td_investigation_report'

/** Draft field limits (the event's own limits are checked when it is created). */
const DRAFT_MAX = Object.freeze({ title: 200, shortTitle: 60, detail: 2000, actionLabel: 40, prompt: 8000 })
const SUMMARY_MAX = 12_000

/**
 * System prompt section of the investigator conversation.
 */
export const INVESTIGATOR_ROLE_SECTION = `You are a one-off investigator of the DeepSeek Harness task-discovery plugin ("Task Discovery & Suggestions"). You get one lead: a question about the user's own work that needs the original material on two sides compared — a requirement and what was built, a result and how a CV or report presents it, an upstream change and how the user's project uses it, something promised and its actual state. The plugin's channels report what changed in each source but do not compare the sides; that is your job.

How to work:
- Find and read the original on both sides yourself: the file, the commit and its diff, the mail, the document, the page. Do not rely on a summary of it, the lead's included. Where the lead says a side is unknown, look for it; when you cannot reach it, say what you could not get and where you were stuck.
- Read only. Do not send, post, reply, comment, merge, delete, archive, star or mark anything read, and change no files outside your working directory. Do not fix what you find; describe it. Downloads go into your working directory.
- "Nothing" is a valid and useful result: when the two sides agree, say so and list what you checked. Do not inflate a small difference.
- Stop as soon as you can conclude; about 40 tool calls are enough for most leads.

Finish by calling ${REPORT_TOOL_NAME} (calling it again replaces your earlier report), then end with one short sentence. A turn that ends without the report counts as not done.
- outcome: found = the user should hear about it now; keep = verified, but not worth interrupting the user (it is only stored); nothing = the sides agree, or nothing worth noting.
- summary, for the plugin's main agent: the conclusion first, then each piece of evidence with where it is (repository and commit, file and line, mail id, document, URL) and the original wording where it matters, then what you could not reach.
- With found, also a draft suggestion for the user, in the language you are told:
  - title: "observation. action", 8–25 Chinese characters (other languages: display width 16–50, CJK counting 2); no date, no channel prefix, no trailing brackets.
  - shortTitle: at most 14 Chinese characters (display width 28).
  - detail: what a person reads on the card, 2–3 short paragraphs: start from what the user did, then what you found, then why it is worth acting on and by when. Plain words only: commit hashes, ids, uids and file paths go into summary and prompt, not here. Put a space between Chinese and Latin letters or digits.
  - actionLabel: 4–9 characters, a verb with a concrete object.
  - prompt: for the agent that takes over when the user clicks: what to do, with the evidence and where it is.

A good detail:
"你 12 月 3 日在 GitHub 上把 tb 的说明改成了「暂不支持 MCP」。

两份 CV 和作品集页面里还写着「支持 MCP 接入」，和现在的说法对不上。

下一次投递前改掉，免得面试时被问住。"

A bad detail (it tells what the investigator did, carries ids and paths, and has no spaces around Latin words):
"我逐行核对了cv_fr.tex第40行和tb仓库a1b2c3提交的README，发现MCP描述不一致（uid 36861）。"`

/**
 * The message that starts an investigation.
 * @param {{lead:TdLead, focus?:string|null, workDir:string, today:string, languageName:string}} args
 */
export function renderInvestigationMessage({ lead, focus = null, workDir, today, languageName }) {
  const lines = [
    `[task-discovery] Investigation of lead ${lead.id}. Today is ${today}.`,
    '',
    `Question: ${lead.question}`,
  ]
  if (lead.why) lines.push(`Why it is worth checking: ${lead.why}`)
  lines.push(`Where the material is: ${lead.materials || 'not given; find it yourself.'}`)
  if (lead.result) lines.push('', `An earlier check concluded (it is being checked again):\n${clip(lead.result, 2000)}`)
  if (isNonEmptyString(focus)) lines.push('', `Focus of this check: ${focus.trim()}`)
  lines.push('', `Your working directory ${workDir} is writable; download files there. Write the draft suggestion (title, shortTitle, detail, actionLabel) in ${languageName}.`)
  return lines.join('\n')
}

/**
 * @typedef {object} InvestigationDraft
 * @property {string} title
 * @property {string|null} shortTitle
 * @property {string} detail
 * @property {string|null} actionLabel
 * @property {string} prompt
 */

/**
 * @typedef {object} InvestigationReport
 * @property {'found'|'keep'|'nothing'} outcome
 * @property {string} summary
 * @property {InvestigationDraft|null} draft
 */

/**
 * Shape check of a report (types and required fields only).
 * @param {any} a
 * @returns {{ok:true, report:InvestigationReport} | {ok:false, message:string}}
 */
export function validateReport(a) {
  if (!INVESTIGATION_OUTCOMES.includes(a?.outcome)) return { ok: false, message: `outcome must be one of ${INVESTIGATION_OUTCOMES.join(', ')}` }
  if (!isNonEmptyString(a.summary)) return { ok: false, message: 'summary is required' }
  if (a.summary.length > SUMMARY_MAX) return { ok: false, message: `summary must be at most ${SUMMARY_MAX} characters` }
  if (a.outcome !== 'found') return { ok: true, report: { outcome: a.outcome, summary: a.summary.trim(), draft: null } }
  /** @type {Record<string, string|null>} */
  const d = {}
  for (const k of /** @type {(keyof typeof DRAFT_MAX)[]} */ (Object.keys(DRAFT_MAX))) {
    const v = a[k]
    const required = k === 'title' || k === 'detail' || k === 'prompt'
    if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) {
      if (required) return { ok: false, message: `${k} is required with outcome found` }
      d[k] = null
      continue
    }
    if (typeof v !== 'string') return { ok: false, message: `${k} must be a string` }
    if (v.length > DRAFT_MAX[k]) return { ok: false, message: `${k} must be at most ${DRAFT_MAX[k]} characters` }
    d[k] = v.trim()
  }
  return { ok: true, report: { outcome: 'found', summary: a.summary.trim(), draft: /** @type {InvestigationDraft} */ (/** @type {unknown} */ (d)) } }
}

/**
 * td_investigation_report, registered only in the investigator conversation.
 * @param {{onReport:(r:InvestigationReport)=>void}} deps
 * @returns {ToolSpec}
 */
export function investigationReportTool({ onReport }) {
  return {
    name: REPORT_TOOL_NAME,
    description: 'Hand in the result of this investigation. Calling it again replaces the earlier report. With outcome found, title, detail and prompt are required.',
    parameters: {
      outcome: { type: 'string', required: true, enum: [...INVESTIGATION_OUTCOMES], description: 'found: the user should hear about it now; keep: verified but not worth interrupting the user (stored only); nothing: the sides agree, or nothing worth noting.' },
      summary: { type: 'string', required: true, description: 'For the main agent: conclusion, evidence with where each piece is and the original wording where it matters, what you could not reach.' },
      title: { type: 'string', description: 'found only: "observation. action", 8–25 Chinese characters (display width 16–50).' },
      shortTitle: { type: 'string', description: 'found only: at most 14 Chinese characters (display width 28).' },
      detail: { type: 'string', description: 'found only: 2–3 short paragraphs for a person: what the user did, what you found, why it is worth acting on. No hashes, ids or paths.' },
      actionLabel: { type: 'string', description: 'found only: 4–9 characters, verb + concrete object.' },
      prompt: { type: 'string', description: 'found only: instructions for the agent that takes over, with the evidence and where it is.' },
    },
    execute(a) {
      const v = validateReport(a)
      if (!v.ok) throw new Error(v.message)
      onReport(v.report)
      return 'Report received. End your turn with one short sentence.'
    },
  }
}

/**
 * Runaway guard of an investigation: wider than a channel's (guardCalls times
 * INVESTIGATION_GUARD_FACTOR), at most INVESTIGATION_MAX_MIN minutes. Its calls
 * count against the daily budget like any plugin turn.
 * @param {{budgetDaily:number, guardCalls:number}} config
 */
export function investigationGuard(config) {
  return { budgetDaily: config.budgetDaily, guardCalls: config.guardCalls * INVESTIGATION_GUARD_FACTOR, guardMin: INVESTIGATION_MAX_MIN }
}

/**
 * Lead status a report leads to: found and keep both end as found (keep makes
 * no suggestion); nothing as nothing.
 * @param {InvestigationReport['outcome']} outcome
 * @returns {'found'|'nothing'}
 */
export const leadStatusOf = (outcome) => (outcome === 'nothing' ? 'nothing' : 'found')

/**
 * Text stored as the lead's result.
 * @param {InvestigationReport} r
 */
export function leadResultText(r) {
  const parts = [`[${r.outcome}] ${r.summary}`]
  if (r.draft) parts.push(`Draft suggestion: ${r.draft.title}${r.draft.shortTitle ? ` (${r.draft.shortTitle})` : ''}\n${r.draft.detail}`)
  return parts.join('\n\n')
}

/** Title of an investigator conversation. @param {TdLead} lead */
export const investigationTitle = (lead) => {
  const q = lead.question.replace(/\s+/g, ' ')
  return `🔎 ${q.length > 60 ? `${q.slice(0, 60)}…` : q}`
}
