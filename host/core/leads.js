// Lead pool rules: a lead is a question worth checking that nobody has checked
// yet. Cheap steps put leads in; a strong model takes one at a time. Pure
// functions only: no clock, no storage, ids come from the caller.

import { isNonEmptyString, isPlainObject } from './util.js'

/** @typedef {import('./types.js').TdLead} TdLead */
/** @typedef {import('./types.js').LeadStatus} LeadStatus */

export const LEAD_LIMITS = Object.freeze({ question: 300, why: 600, materials: 1200, result: 4000 })
/** Leads in status open or checking, together. */
export const LEAD_ACTIVE_MAX = 30
/** Leads that are done (found, nothing, dropped) kept by statusAt; older ones are cut on write. */
export const LEAD_DONE_KEEP = 200
export const LEAD_STATUSES = /** @type {const} */ (['open', 'checking', 'found', 'nothing', 'dropped'])

const bad = (/** @type {string} */ message) => ({ ok: /** @type {const} */ (false), code: /** @type {const} */ ('invalid-input'), message })

/** @param {TdLead} lead */
const isActive = (lead) => lead.status === 'open' || lead.status === 'checking'

/**
 * Clip a finding, saying how much was cut.
 * @param {string} text
 * @param {number} [max]
 */
export function clipResult(text, max = LEAD_LIMITS.result) {
  if (text.length <= max) return text
  return `${text.slice(0, max)}\n\n[… truncated: ${text.length - max} more characters]`
}

/**
 * Shape validation of a new lead.
 * @param {unknown} input {question, why?, materials?, from}
 * @returns {{ok:true, value:{question:string, why:string, materials:string, from:TdLead['from']}} | {ok:false, code:'invalid-input', message:string}}
 */
export function validateLeadInput(input) {
  if (!isPlainObject(input)) return bad('input must be an object')
  const { question, why = '', materials = '', from } = input
  if (!isNonEmptyString(question)) return bad('question must be a non-empty string')
  if (question.trim().length > LEAD_LIMITS.question) return bad(`question must be at most ${LEAD_LIMITS.question} characters`)
  if (typeof why !== 'string' || why.trim().length > LEAD_LIMITS.why) return bad(`why must be a string of at most ${LEAD_LIMITS.why} characters`)
  if (typeof materials !== 'string' || materials.trim().length > LEAD_LIMITS.materials) return bad(`materials must be a string of at most ${LEAD_LIMITS.materials} characters`)
  /** @type {TdLead['from']} */
  let origin
  if (isPlainObject(from) && from.kind === 'main') origin = { kind: 'main' }
  else if (isPlainObject(from) && from.kind === 'channel' && isNonEmptyString(from.channelId)) origin = { kind: 'channel', channelId: from.channelId }
  else return bad("from must be {kind:'channel', channelId} or {kind:'main'}")
  return { ok: true, value: { question: question.trim(), why: why.trim(), materials: materials.trim(), from: origin } }
}

/**
 * Open leads, as listed back when the pool is full.
 * @param {TdLead[]} leads
 */
export const openLeadRefs = (leads) => leads.filter((l) => l.status === 'open').map((l) => ({ id: l.id, question: l.question }))

/**
 * New lead in status open. A full pool (open + checking) is rejected with the
 * open leads.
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
  if (leads.filter(isActive).length >= LEAD_ACTIVE_MAX) return { ok: false, code: 'list-full', list: openLeadRefs(/** @type {TdLead[]} */ (leads)) }
  /** @type {TdLead} */
  const lead = { id, ...v.value, createdAt: now, status: 'open', statusAt: now, result: null, eventId: null, checks: 0 }
  return { ok: true, lead }
}

/** Allowed moves: from status to the statuses it can go to. found and dropped are final. */
const TRANSITIONS = /** @type {Record<string, readonly string[]>} */ ({
  open: ['checking', 'dropped'],
  checking: ['found', 'nothing', 'open'],
  nothing: ['open'],
})

/**
 * Move a lead along the state machine. Finishing a check (found / nothing)
 * needs `result` and counts one check. Going back to open keeps the old result.
 * @param {object} args
 * @param {TdLead} args.lead
 * @param {LeadStatus} args.to
 * @param {string} [args.result]
 * @param {number} args.now
 * @returns {{ok:true, lead:TdLead} | {ok:false, code:'invalid-transition', status:LeadStatus} | {ok:false, code:'invalid-input', message:string}}
 */
export function transitionLead({ lead, to, result, now }) {
  if (!TRANSITIONS[lead.status]?.includes(to)) return { ok: false, code: 'invalid-transition', status: lead.status }
  const next = { ...lead, status: to, statusAt: now }
  if (to === 'found' || to === 'nothing') {
    if (!isNonEmptyString(result)) return bad(`result is required when moving to ${to}`)
    next.result = clipResult(result.trim())
    next.checks = lead.checks + 1
  }
  return { ok: true, lead: next }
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
 * Cut the oldest done leads (found, nothing, dropped; by statusAt) beyond
 * LEAD_DONE_KEEP; the others keep their order.
 * @param {readonly TdLead[]} leads
 * @returns {TdLead[]}
 */
export function pruneLeads(leads) {
  const done = leads.map((l, i) => ({ l, i })).filter((x) => !isActive(x.l))
  if (done.length <= LEAD_DONE_KEEP) return [...leads]
  done.sort((a, b) => b.l.statusAt - a.l.statusAt || b.i - a.i)
  const cut = new Set(done.slice(LEAD_DONE_KEEP).map((x) => x.l.id))
  return leads.filter((l) => !cut.has(l.id))
}
