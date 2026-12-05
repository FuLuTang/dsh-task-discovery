// Built-in conversation channel: session filtering and zero-cost signals
// (PLAN section 8). Inputs are DSH-independent summaries built by the host.

import { MINUTE } from './util.js'

/**
 * Simplified session summary (built by host/conversation.js from
 * sessionController.list + sessionPersistence.list + workspaceRegistry).
 * @typedef {object} SessionSummary
 * @property {string} id
 * @property {'subagent'|'side'|null} origin
 * @property {string|null} parentSessionId
 * @property {string|null} workspaceId
 * @property {boolean} running
 * @property {boolean} archived
 * @property {number|null} lastEventAt time of the last log event (any kind)
 * @property {string|null} revision opaque log revision token
 */

/**
 * Simplified log event for signal detection.
 * @typedef {{type:'turn/start'|'turn/end'|'user'|'assistant', at:number, text?:string}} SimpleEvent
 */

export const QUIET_MINUTES = 30

/**
 * @typedef {'own'|'subagent'|'side'|'child'|'excluded-workspace'|'archived'|'running'|'recent'|'unchanged'} SkipReason
 */

/**
 * Pick sessions worth reading for the conversation channel.
 * @param {object} args
 * @param {SessionSummary[]} args.sessions
 * @param {Iterable<string>} args.ownSessionIds plugin's own main / channel sessions
 * @param {Iterable<string>} args.excludedWorkspaceIds
 * @param {Record<string,string|null>} args.watermark sessionId -> revision seen last time
 * @param {number} args.now
 * @param {number} [args.quietMin]
 * @returns {{candidates:SessionSummary[], skipped:{id:string, reason:SkipReason}[]}}
 */
export function filterSessions({ sessions, ownSessionIds, excludedWorkspaceIds, watermark, now, quietMin = QUIET_MINUTES }) {
  const own = new Set(ownSessionIds)
  const excluded = new Set(excludedWorkspaceIds)
  /** @type {SessionSummary[]} */
  const candidates = []
  /** @type {{id:string, reason:SkipReason}[]} */
  const skipped = []
  for (const s of sessions) {
    /** @type {SkipReason|null} */
    let reason = null
    if (own.has(s.id)) reason = 'own'
    else if (s.origin === 'subagent') reason = 'subagent'
    else if (s.origin === 'side') reason = 'side'
    else if (s.parentSessionId) reason = 'child'
    else if (s.workspaceId !== null && excluded.has(s.workspaceId)) reason = 'excluded-workspace'
    else if (s.archived) reason = 'archived'
    else if (s.running) reason = 'running'
    else if (s.lastEventAt === null || now - s.lastEventAt < quietMin * MINUTE) reason = 'recent'
    else if (Object.hasOwn(watermark, s.id) && watermark[s.id] === s.revision) reason = 'unchanged'
    if (reason) skipped.push({ id: s.id, reason })
    else candidates.push(s)
  }
  return { candidates, skipped }
}

/**
 * First watermark: everything as of now, so history is not back-filled.
 * @param {SessionSummary[]} sessions
 * @returns {Record<string,string|null>}
 */
export function initialWatermark(sessions) {
  /** @type {Record<string,string|null>} */
  const out = {}
  for (const s of sessions) out[s.id] = s.revision
  return out
}

/**
 * Advance the watermark for sessions that were read.
 * @param {Record<string,string|null>} watermark
 * @param {SessionSummary[]} read
 */
export function advanceWatermark(watermark, read) {
  const out = { ...watermark }
  for (const s of read) out[s.id] = s.revision
  return out
}

/**
 * True when the text ends with a question (ASCII or full-width '?'), ignoring
 * trailing whitespace, closing quotes/brackets and markdown emphasis.
 * @param {string} text
 */
export function endsWithQuestion(text) {
  const trimmed = String(text).replace(/[\s"'”’」』）)\]*_`~]+$/u, '')
  return /[?？]$/u.test(trimmed)
}

/**
 * Zero-cost signals from a session's simplified events (chronological).
 * @param {SimpleEvent[]} events
 * @returns {{unclosedTurn:boolean, unansweredQuestion:boolean}}
 */
export function zeroCostSignals(events) {
  let open = 0
  /** @type {SimpleEvent|null} */
  let lastMessage = null
  for (const e of events) {
    if (e.type === 'turn/start') open++
    else if (e.type === 'turn/end') open = Math.max(0, open - 1)
    else if (e.type === 'user' || e.type === 'assistant') lastMessage = e
  }
  const unansweredQuestion = lastMessage !== null && lastMessage.type === 'assistant' && endsWithQuestion(lastMessage.text ?? '')
  return { unclosedTurn: open > 0, unansweredQuestion }
}

/**
 * Anchor states for conversation events (anchor = session id): archived or
 * missing sessions are closed, everything else unknown.
 * @param {{externalId:string}[]} anchors
 * @param {{archivedIds:Iterable<string>, existingIds?:Iterable<string>|null}} facts
 * @returns {Record<string,'closed'|'unknown'>}
 */
export function conversationAnchorStates(anchors, { archivedIds, existingIds = null }) {
  const archived = new Set(archivedIds)
  const existing = existingIds ? new Set(existingIds) : null
  /** @type {Record<string,'closed'|'unknown'>} */
  const out = {}
  for (const { externalId } of anchors) {
    out[externalId] = archived.has(externalId) || (existing !== null && !existing.has(externalId)) ? 'closed' : 'unknown'
  }
  return out
}
