// Lead pool rules: a lead is a note that something is worth finding out but
// has not been found out yet, with where to look. Channels and the main agent
// put leads in; the main agent closes them with a conclusion, which stays on
// record so the same question is not checked again. Pure functions only: no
// clock, no storage, ids come from the caller.

import { isNonEmptyString, isPlainObject } from './util.js'

/** @typedef {import('./types.js').TdLead} TdLead */
/** @typedef {import('./types.js').LeadOutcome} LeadOutcome */

export const LEAD_LIMITS = Object.freeze({ question: 300, why: 600, where: 1200, conclusion: 4000 })
/** Open leads at most. */
export const LEAD_OPEN_MAX = 30
/** Closed leads kept, newest by statusAt; older ones are cut on write. */
export const LEAD_CLOSED_KEEP = 200
export const LEAD_STATUSES = /** @type {const} */ (['open', 'closed'])
/**
 * How a lead was closed: told = found out and told the user (a suggestion);
 * noted = true but not worth interrupting the user (kept in the notes);
 * nothing = nothing to it; dropped = no longer worth finding out.
 */
export const LEAD_OUTCOMES = /** @type {const} */ (['told', 'noted', 'nothing', 'dropped'])

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

const bad = (/** @type {string} */ message) => ({ ok: /** @type {const} */ (false), code: /** @type {const} */ ('invalid-input'), message })

/**
 * A calendar date 'YYYY-MM-DD' that exists.
 * @param {unknown} v
 * @returns {v is string}
 */
export function isDateKey(v) {
  if (typeof v !== 'string' || !DATE_RE.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

/**
 * Clip a conclusion, saying how much was cut.
 * @param {string} text
 * @param {number} [max]
 */
export function clipConclusion(text, max = LEAD_LIMITS.conclusion) {
  if (text.length <= max) return text
  return `${text.slice(0, max)}\n\n[… truncated: ${text.length - max} more characters]`
}

/**
 * Shape validation of a new lead.
 * @param {unknown} input {question, why?, where?, notBefore?, from}
 * @returns {{ok:true, value:{question:string, why:string, where:string, notBefore:string|null, from:TdLead['from']}} | {ok:false, code:'invalid-input', message:string}}
 */
export function validateLeadInput(input) {
  if (!isPlainObject(input)) return bad('input must be an object')
  const { question, why = '', where = '', notBefore = null, from } = input
  if (!isNonEmptyString(question)) return bad('question must be a non-empty string')
  if (question.trim().length > LEAD_LIMITS.question) return bad(`question must be at most ${LEAD_LIMITS.question} characters`)
  if (typeof why !== 'string' || why.trim().length > LEAD_LIMITS.why) return bad(`why must be a string of at most ${LEAD_LIMITS.why} characters`)
  if (typeof where !== 'string' || where.trim().length > LEAD_LIMITS.where) return bad(`where must be a string of at most ${LEAD_LIMITS.where} characters`)
  const day = typeof notBefore === 'string' && !notBefore.trim() ? null : notBefore
  if (day !== null && !isDateKey(day)) return bad('notBefore must be a date YYYY-MM-DD, or null')
  /** @type {TdLead['from']} */
  let origin
  if (isPlainObject(from) && from.kind === 'main') origin = { kind: 'main' }
  else if (isPlainObject(from) && from.kind === 'channel' && isNonEmptyString(from.channelId)) origin = { kind: 'channel', channelId: from.channelId }
  else return bad("from must be {kind:'channel', channelId} or {kind:'main'}")
  return { ok: true, value: { question: question.trim(), why: why.trim(), where: where.trim(), notBefore: day, from: origin } }
}

/**
 * Open leads, as listed back when the pool is full.
 * @param {readonly TdLead[]} leads
 */
export const openLeadRefs = (leads) => leads.filter((l) => l.status === 'open').map((l) => ({ id: l.id, question: l.question }))

/**
 * New open lead. A full pool is rejected with the open leads.
 * @param {object} args
 * @param {unknown} args.input
 * @param {readonly TdLead[]} args.leads
 * @param {number} args.now
 * @param {string} args.id
 * @returns {{ok:true, lead:TdLead} | {ok:false, code:'invalid-input', message:string} | {ok:false, code:'list-full', list:{id:string, question:string}[]}}
 */
export function createLead({ input, leads, now, id }) {
  const v = validateLeadInput(input)
  if (!v.ok) return v
  if (leads.filter((l) => l.status === 'open').length >= LEAD_OPEN_MAX) return { ok: false, code: 'list-full', list: openLeadRefs(leads) }
  /** @type {TdLead} */
  const lead = { id, ...v.value, createdAt: now, status: 'open', statusAt: now, outcome: null, conclusion: null, eventId: null }
  return { ok: true, lead }
}

/**
 * Close an open lead with how it ended and a conclusion (both required).
 * @param {object} args
 * @param {TdLead} args.lead
 * @param {unknown} args.outcome
 * @param {unknown} args.conclusion
 * @param {number} args.now
 * @returns {{ok:true, lead:TdLead} | {ok:false, code:'not-open'} | {ok:false, code:'invalid-input', message:string}}
 */
export function closeLead({ lead, outcome, conclusion, now }) {
  if (lead.status !== 'open') return { ok: false, code: 'not-open' }
  if (!LEAD_OUTCOMES.includes(/** @type {any} */ (outcome))) return bad(`outcome must be one of ${LEAD_OUTCOMES.join(', ')}`)
  if (!isNonEmptyString(conclusion)) return bad('conclusion is required')
  return { ok: true, lead: { ...lead, status: 'closed', statusAt: now, outcome: /** @type {LeadOutcome} */ (outcome), conclusion: clipConclusion(conclusion.trim()) } }
}

/**
 * Record the suggestion made from a lead.
 * @param {TdLead} lead
 * @param {unknown} eventId
 * @returns {{ok:true, lead:TdLead} | {ok:false, code:'invalid-input', message:string}}
 */
export function setLeadEventId(lead, eventId) {
  if (!isNonEmptyString(eventId)) return bad('eventId must be a non-empty string')
  return { ok: true, lead: { ...lead, eventId } }
}

/**
 * True while an open lead's "not before" date is still ahead.
 * @param {Pick<TdLead,'status'|'notBefore'>} lead
 * @param {string} today local 'YYYY-MM-DD'
 */
export const leadNotYet = (lead, today) => lead.status === 'open' && typeof lead.notBefore === 'string' && lead.notBefore > today

/**
 * Cut the oldest closed leads (by statusAt) beyond LEAD_CLOSED_KEEP; the
 * others keep their order.
 * @param {readonly TdLead[]} leads
 * @returns {TdLead[]}
 */
export function pruneLeads(leads) {
  const closed = leads.map((l, i) => ({ l, i })).filter((x) => x.l.status !== 'open')
  if (closed.length <= LEAD_CLOSED_KEEP) return [...leads]
  closed.sort((a, b) => b.l.statusAt - a.l.statusAt || b.i - a.i)
  const cut = new Set(closed.slice(LEAD_CLOSED_KEEP).map((x) => x.l.id))
  return leads.filter((l) => !cut.has(l.id))
}
