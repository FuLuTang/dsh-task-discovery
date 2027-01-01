// Event state machine and creation rules (CONTRACT section 5). The code only
// enforces behaviour rules; judgement calls are left to the main agent, which
// receives the relevant facts in return values. No expiry, no similarity.

import { DAY, isHttpUrl, isNonEmptyString, isPlainObject } from './util.js'
import { addToList, findScope, getList, removeFromAllLists } from './lists.js'
import { localDateKey } from './budget.js'

/** @typedef {import('./types.js').TdEvent} TdEvent */
/** @typedef {import('./types.js').TdLists} TdLists */
/** @typedef {import('./types.js').TdFeedback} TdFeedback */
/** @typedef {import('./types.js').EventStatus} EventStatus */
/** @typedef {import('./types.js').StatusReason} StatusReason */
/** @typedef {import('./budget.js').TzOffset} TzOffset */

export const TRIGGERS = Object.freeze(['incoming', 'deadline', 'mismatch', 'external_change', 'stale', 'opportunity'])
export const ACTIONS = Object.freeze(['reply', 'submit', 'fix', 'decide', 'follow_up', 'aware'])
export const URGENCIES = Object.freeze(['overdue', 'within_48h', 'this_week', 'none_or_later'])
export const DOWN_REASONS = Object.freeze(['done', 'irrelevant', 'incorrect', 'bad_timing'])
/** @param {string} value */
export const normalizeDownReason = value => value === 'outdated' || value === 'timing' ? 'bad_timing' : value
export const CLOSE_REASONS = Object.freeze(['time_passed', 'done', 'replaced', 'mistaken'])

export const LIMITS = Object.freeze({
  /** visible characters (link text counts, link targets do not) */
  title: 200,
  /** raw characters, links included */
  titleRaw: 2000,
  prompt: 8000,
  detail: 2000,
  externalId: 500,
  url: 2000,
  icon: 64,
})

/**
 * Inline link inside an event title: `[text](http(s)://…)` (a web page) or
 * `[text](dsh://session/<sessionId>)` (a DSH conversation; the id is
 * [A-Za-z0-9_-], at most 128 characters). Other targets stay plain text.
 */
const TITLE_LINK_RE = /\[([^\[\]\n]+)\]\((https?:\/\/[^\s()]+|dsh:\/\/session\/[A-Za-z0-9_-]{1,128})\)/g

/** Session id of a `dsh://session/<id>` link target, or null. @param {string} url */
export function dshSessionOf(url) {
  const m = /^dsh:\/\/session\/([A-Za-z0-9_-]{1,128})$/.exec(String(url ?? ''))
  return m ? m[1] : null
}

/**
 * Split an event title into plain text and inline links. Only http(s) and
 * dsh://session/<id> targets are links; anything else stays plain text.
 * @param {string} title
 * @returns {{type:'text', text:string}[] | ({type:'text', text:string}|{type:'link', text:string, url:string})[]}
 */
export function parseTitleLinks(title) {
  /** @type {({type:'text', text:string}|{type:'link', text:string, url:string})[]} */
  const out = []
  let last = 0
  for (const m of String(title ?? '').matchAll(TITLE_LINK_RE)) {
    const i = /** @type {number} */ (m.index)
    if (i > last) out.push({ type: 'text', text: title.slice(last, i) })
    out.push({ type: 'link', text: m[1], url: m[2] })
    last = i + m[0].length
  }
  if (last < String(title ?? '').length) out.push({ type: 'text', text: String(title).slice(last) })
  return out
}

/**
 * The title as the user reads it (link targets removed).
 * @param {string} title
 */
export function visibleTitle(title) {
  return parseTitleLinks(title).map((p) => p.text).join('')
}

/** Tombstones returned for anchorless creations (same channel, newest first). */
export const RELATED_TOMBSTONES_UNANCHORED = 10

export const INVALID_REASONS = /** @type {const} */ (['anchor-closed', 'closed-by-agent', 'closed-by-user', 'workspace-removed'])

/**
 * Lowercase + NFKC, whitespace removed; used for tombstone text search.
 * @param {string} text
 */
export function normalizeText(text) {
  return String(text ?? '').normalize('NFKC').toLowerCase().replace(/\s+/gu, '')
}

/**
 * Icon: a built-in icon name or any emoji. Unknown values fall back at display
 * time, so only basic sanity is checked here.
 * @param {unknown} v
 */
export function isValidIcon(v) {
  // eslint-disable-next-line no-control-regex
  return typeof v === 'string' && v.trim().length > 0 && v.length <= LIMITS.icon && !/[\u0000-\u001f\u007f]/u.test(v)
}

/** @typedef {import('./types.js').EventKind} EventKind */

export const EVENT_KINDS = /** @type {const} */ (['reminder', 'discovery'])

/**
 * Kind of an event; events stored before kinds existed are reminders.
 * @param {{kind?:EventKind}} e
 * @returns {EventKind}
 */
export const eventKind = (e) => (e.kind === 'discovery' ? 'discovery' : 'reminder')

/**
 * @typedef {object} EventInput
 * @property {string} title
 * @property {string} prompt
 * @property {string|null} [channelId] required for a reminder; a discovery may have none
 * @property {EventKind} [kind] default 'reminder'
 * @property {string} [trigger]
 * @property {string} [action]
 * @property {string} [urgency]
 * @property {string|null} [icon]
 * @property {{externalId:string, url?:string|null}|null} [anchor]
 * @property {boolean} [pushGlobal] default false
 */

/**
 * @typedef {{title:string, prompt:string|null, detail:string|null, kind:EventKind, trigger?:string, action?:string, urgency?:string, channelId:string|null, icon:string|null, anchor:{externalId:string, url:string|null}|null, pushGlobal:boolean}} ValidEventInput
 */

/**
 * Shape validation of creation input. Links must be http(s).
 * @param {unknown} input
 * @returns {{ok:true, value:ValidEventInput} | {ok:false, code:'invalid-input', message:string}}
 */
export function validateEventInput(input) {
  const bad = (/** @type {string} */ message) => ({ ok: /** @type {const} */ (false), code: /** @type {const} */ ('invalid-input'), message })
  if (!isPlainObject(input)) return bad('input must be an object')
  const { title, channelId = null, icon = null, anchor = null, pushGlobal = false, kind = 'reminder' } = /** @type {any} */ (input)
  // prompt (for the agent) and detail (for the person) may each be absent; one of them is needed.
  const text = (/** @type {unknown} */ v) => (v === undefined || v === null || (typeof v === 'string' && !v.trim()) ? null : v)
  const prompt = text(/** @type {any} */ (input).prompt)
  const detail = text(/** @type {any} */ (input).detail)
  if (!isNonEmptyString(title) || !visibleTitle(title).trim()) return bad('title must be a non-empty string')
  if (visibleTitle(title).length > LIMITS.title) return bad(`title must be at most ${LIMITS.title} visible characters (link targets not counted)`)
  if (title.length > LIMITS.titleRaw) return bad(`title must be at most ${LIMITS.titleRaw} characters including links`)
  if (prompt !== null && (typeof prompt !== 'string' || prompt.length > LIMITS.prompt)) return bad(`prompt must be a string of at most ${LIMITS.prompt} chars, or null`)
  if (detail !== null && (typeof detail !== 'string' || detail.length > LIMITS.detail)) return bad(`detail must be a string of at most ${LIMITS.detail} chars, or null`)
  if (prompt === null && detail === null) return bad('give prompt or detail (or both)')
  if (!EVENT_KINDS.includes(kind)) return bad(`kind must be one of ${EVENT_KINDS.join(', ')}`)
  // Older records and internal writes may omit the three classifications.
  const labels = {}
  for (const [key, choices] of Object.entries({ trigger: TRIGGERS, action: ACTIONS, urgency: URGENCIES })) {
    const value = input[key]
    if (value === undefined) continue
    if (typeof value !== 'string' || !choices.includes(value)) return bad(`${key} must be one of ${choices.join(', ')}`)
    labels[key] = value
  }
  // A discovery may join several sources and have no channel; a reminder always names one.
  if (channelId !== null || kind === 'reminder') {
    if (!isNonEmptyString(channelId)) return bad(kind === 'reminder' ? 'channelId must be a non-empty string' : 'channelId must be null or a non-empty string')
  }
  if (icon !== null && !isValidIcon(icon)) return bad('icon must be null, a built-in icon name or an emoji')
  if (typeof pushGlobal !== 'boolean') return bad('pushGlobal must be a boolean')
  /** @type {{externalId:string,url:string|null}|null} */
  let anchorOut = null
  if (anchor !== null) {
    if (!isPlainObject(anchor)) return bad('anchor must be null or {externalId, url}')
    const { externalId, url = null } = /** @type {any} */ (anchor)
    if (!isNonEmptyString(externalId) || externalId.length > LIMITS.externalId) return bad('anchor.externalId must be a non-empty string')
    if (url !== null && url !== '' && !isHttpUrl(url)) return bad('anchor.url must be null or an http(s) URL')
    anchorOut = { externalId, url: url || null }
  }
  return { ok: true, value: { title: title.trim(), prompt, detail, kind, ...labels, channelId, icon, anchor: anchorOut, pushGlobal } }
}

/**
 * @typedef {{id:string, title:string, status:EventStatus, statusReason:StatusReason, statusAt:number|null}} TombstoneRef
 */

/** @param {TdEvent} e @returns {TombstoneRef} */
const tombstoneRef = (e) => ({ id: e.id, title: e.title, status: e.status, statusReason: e.statusReason, statusAt: e.statusAt })

/**
 * Tombstones relevant to a new event: every tombstone with the same anchor,
 * or the newest RELATED_TOMBSTONES_UNANCHORED of the same channel.
 * @param {Iterable<TdEvent>} events
 * @param {ValidEventInput} value
 * @returns {TombstoneRef[]}
 */
export function relatedTombstones(events, value) {
  const stones = Array.from(events).filter((e) => e.status !== 'active')
  const byTime = (/** @type {TdEvent} */ a, /** @type {TdEvent} */ b) => (b.statusAt ?? 0) - (a.statusAt ?? 0)
  if (value.anchor) {
    const ext = value.anchor.externalId
    return stones.filter((e) => e.anchor?.externalId === ext).sort(byTime).map(tombstoneRef)
  }
  return stones.filter((e) => e.channelId === value.channelId).sort(byTime).slice(0, RELATED_TOMBSTONES_UNANCHORED).map(tombstoneRef)
}

/**
 * @typedef {{ok:true, event:TdEvent, lists:TdLists, updated:true}
 *  | {ok:true, event:TdEvent, lists:TdLists, updated:false, relatedTombstones:TombstoneRef[]}
 *  | {ok:false, code:'invalid-input', message:string}
 *  | {ok:false, code:'unknown-scope'}
 *  | {ok:false, code:'list-full', list:{id:string, title:string}[]}} CreateResult
 */

/**
 * Create an event, or update the active event with the same anchor.
 *
 * An anchored input whose externalId already has an active event updates that
 * event in place (its list and position are kept, `scope` is ignored) and does
 * not need room in the target list. Otherwise a full target list is rejected
 * with the list contents.
 * @param {object} args
 * @param {unknown} args.input EventInput
 * @param {string} args.scope 'global' or workspace id
 * @param {TdLists} args.lists
 * @param {Iterable<TdEvent>} args.events all events including tombstones
 * @param {{listCap:number}} args.config
 * @param {number} args.now
 * @param {string} args.id id for a new event
 * @param {number} [args.position] insertion index (default end)
 * @returns {CreateResult}
 */
export function createEvent({ input, scope, lists, events, config, now, id, position }) {
  const all = Array.from(events)
  // Rule 2 first: an update needs no room in the list. Fields omitted from the
  // input keep their stored values.
  const rawAnchor = isPlainObject(input) && isPlainObject(input.anchor) ? input.anchor : null
  const ext = rawAnchor && typeof rawAnchor.externalId === 'string' ? rawAnchor.externalId : null
  const existing = ext ? all.find((e) => e.status === 'active' && e.anchor?.externalId === ext) : undefined
  if (existing) {
    const raw = /** @type {Record<string, unknown>} */ (input)
    const pick = (/** @type {string} */ k, /** @type {unknown} */ old) => (Object.hasOwn(raw, k) && raw[k] !== undefined ? raw[k] : old)
    const anchorIn = /** @type {Record<string, unknown>} */ (rawAnchor)
    const merged = {
      title: pick('title', existing.title),
      prompt: pick('prompt', existing.prompt),
      detail: pick('detail', existing.detail ?? null),
      kind: pick('kind', eventKind(existing)),
      trigger: pick('trigger', existing.trigger),
      action: pick('action', existing.action),
      urgency: pick('urgency', existing.urgency),
      channelId: pick('channelId', existing.channelId),
      icon: pick('icon', existing.icon),
      pushGlobal: pick('pushGlobal', existing.pushGlobal),
      anchor: { externalId: existing.anchor?.externalId, url: Object.hasOwn(anchorIn, 'url') && anchorIn.url !== undefined ? anchorIn.url : existing.anchor?.url ?? null },
    }
    const mv = validateEventInput(merged)
    if (!mv.ok) return mv
    const event = { ...existing, ...mv.value, verifiedAt: now }
    return { ok: true, event, lists, updated: true }
  }
  const v = validateEventInput(input)
  if (!v.ok) return v
  const value = v.value
  const target = getList(lists, scope)
  if (!target) return { ok: false, code: 'unknown-scope' }
  if (target.length >= config.listCap) {
    const byId = new Map(all.map((e) => [e.id, e]))
    return { ok: false, code: 'list-full', list: target.map((tid) => ({ id: tid, title: byId.get(tid)?.title ?? '' })) }
  }
  /** @type {TdEvent} */
  const event = {
    id,
    ...value,
    createdAt: now,
    verifiedAt: now,
    firstShownAt: null,
    lastShownAt: null,
    shownDays: 0,
    status: 'active',
    statusReason: null,
    statusAt: null,
  }
  const added = addToList(lists, scope, id, { listCap: config.listCap, position })
  // Scope and room were checked above, and a new id is in no list.
  return { ok: true, event, lists: /** @type {{lists:TdLists}} */ (added).lists, updated: false, relatedTombstones: relatedTombstones(all, value) }
}

/**
 * Update editable fields of an active event; marks it verified now.
 * @param {TdEvent} event
 * @param {unknown} patch {title?, prompt?, detail?, kind?, trigger?, action?, urgency?, icon?, anchorUrl?, pushGlobal?}
 * @param {number} now
 * @returns {{ok:true, event:TdEvent} | {ok:false, code:'not-active'|'invalid-input', message?:string}}
 */
export function updateEvent(event, patch, now) {
  if (event.status !== 'active') return { ok: false, code: 'not-active' }
  if (!isPlainObject(patch)) return { ok: false, code: 'invalid-input', message: 'patch must be an object' }
  /** @type {Record<string, unknown>} */
  const merged = { title: event.title, prompt: event.prompt, detail: event.detail ?? null, kind: eventKind(event), channelId: event.channelId, icon: event.icon, anchor: event.anchor, pushGlobal: event.pushGlobal }
  for (const key of Object.keys(patch)) {
    if (key === 'anchorUrl') {
      if (!event.anchor) return { ok: false, code: 'invalid-input', message: 'event has no anchor' }
      merged.anchor = { externalId: event.anchor.externalId, url: patch.anchorUrl }
      continue
    }
    if (!['title', 'prompt', 'detail', 'kind', 'trigger', 'action', 'urgency', 'icon', 'pushGlobal'].includes(key)) return { ok: false, code: 'invalid-input', message: `field ${key} is not editable` }
    merged[key] = patch[key]
  }
  const v = validateEventInput(merged)
  if (!v.ok) return v
  return { ok: true, event: { ...event, ...v.value, verifiedAt: now } }
}

/** Allowed transitions out of 'active' and the reasons each accepts. */
const TRANSITIONS = /** @type {const} */ ({
  clicked: [null],
  skipped: [null, 'not-interested'],
  invalid: INVALID_REASONS,
})

/**
 * Move an active event to a tombstone state and remove it from every list.
 * Idempotent: a tombstone in any state returns ok with changed=false (the
 * stored status is kept; tombstones never change again).
 * @param {object} args
 * @param {TdEvent} args.event
 * @param {'clicked'|'skipped'|'invalid'} args.to
 * @param {StatusReason} [args.reason]
 * @param {TdLists} args.lists
 * @param {number} args.now
 * @returns {{ok:true, event:TdEvent, lists:TdLists, changed:boolean, scope:string|null} | {ok:false, code:'invalid-transition', status:EventStatus}}
 */
export function transitionEvent({ event, to, reason = null, lists, now }) {
  const allowed = /** @type {readonly (StatusReason)[]|undefined} */ (TRANSITIONS[to])
  if (!allowed || !allowed.includes(reason)) return { ok: false, code: 'invalid-transition', status: event.status }
  if (event.status !== 'active') return { ok: true, event, lists, changed: false, scope: null }
  const scope = findScope(lists, event.id)
  const next = { ...event, status: to, statusReason: reason, statusAt: now }
  return { ok: true, event: next, lists: removeFromAllLists(lists, event.id).lists, changed: true, scope }
}

/** @param {{linkOpenedAt?:number, linkClicked?:boolean}} event */
export function hasOpenedLink(event) {
  return Number.isFinite(event.linkOpenedAt) || event.linkClicked === true
}

// Engagement is not lifecycle status: dismissal never erases a link open,
// and only a send after prefill outranks it. Keep the actual action too.
/** @param {Pick<TdEvent, 'status'|'sentAfterClick'|'linkOpenedAt'|'linkClicked'>} event */
export function eventOutcome(event) {
  return event.sentAfterClick === true ? 'sent' : hasOpenedLink(event) ? 'link_opened' : event.status
}

/**
 * Feedback record for a click / skip (CONTRACT TdFeedback).
 * @param {{event:TdEvent, kind:'clicked'|'skipped'|'link_click', scope:string|null, workspaceId:string|null, now:number, notInterested?:boolean}} args
 * @returns {TdFeedback}
 */
export function makeFeedback({ event, kind, scope, workspaceId, now, notInterested = false }) {
  const link = Number.isFinite(event.linkOpenedAt) ? { linkOpenedAt: event.linkOpenedAt } : event.linkClicked === true ? { linkClicked: true } : {}
  return { at: now, kind, ...link, ...(kind === 'skipped' ? { reason: notInterested ? 'not-interested' : 'skip' } : {}), ...(notInterested && event.downReason ? { downReason: event.downReason } : {}), eventId: event.id, title: event.title, scope: scope ?? 'global', workspaceId }
}

/**
 * Mark an active event verified now (anchor reported open).
 * @param {TdEvent} event
 * @param {number} now
 * @returns {TdEvent}
 */
export function verifyEvent(event, now) {
  return event.status === 'active' ? { ...event, verifiedAt: now } : event
}

/**
 * Display facts: returns the updated event, or null when nothing needs to be
 * written (already recorded for this local day, or not active).
 * @param {TdEvent} event
 * @param {number} now
 * @param {TzOffset} tz
 * @returns {TdEvent|null}
 */
export function recordShown(event, now, tz) {
  if (event.status !== 'active') return null
  if (event.lastShownAt !== null && localDateKey(event.lastShownAt, tz) === localDateKey(now, tz)) return null
  return { ...event, firstShownAt: event.firstShownAt ?? now, lastShownAt: now, shownDays: event.shownDays + 1 }
}

/**
 * Apply anchor states reported for a channel: 'closed' invalidates the active
 * event with that anchor, 'open' marks it verified, 'unknown' does nothing.
 * @param {object} args
 * @param {Iterable<TdEvent>} args.events
 * @param {string} args.channelId
 * @param {Record<string,'open'|'closed'|'unknown'>} args.anchors
 * @param {TdLists} args.lists
 * @param {number} args.now
 * @returns {{events:TdEvent[], lists:TdLists, closed:string[], verified:string[]}}
 */
export function applyAnchorStates({ events, channelId, anchors, lists, now }) {
  /** @type {TdEvent[]} */
  const updated = []
  /** @type {string[]} */
  const closed = []
  /** @type {string[]} */
  const verified = []
  let nextLists = lists
  for (const ev of events) {
    if (ev.status !== 'active' || ev.channelId !== channelId || !ev.anchor) continue
    const ext = ev.anchor.externalId
    const state = Object.hasOwn(anchors, ext) ? anchors[ext] : undefined
    if (state === 'closed') {
      const res = transitionEvent({ event: ev, to: 'invalid', reason: 'anchor-closed', lists: nextLists, now })
      if (res.ok && res.changed) {
        updated.push(res.event)
        nextLists = res.lists
        closed.push(ev.id)
      }
    } else if (state === 'open') {
      updated.push(verifyEvent(ev, now))
      verified.push(ev.id)
    }
  }
  return { events: updated, lists: nextLists, closed, verified }
}

/**
 * Active anchors of a channel, for script stdin.
 * @param {Iterable<TdEvent>} events
 * @param {string} channelId
 * @returns {{externalId:string, url:string|null}[]}
 */
export function activeAnchors(events, channelId) {
  /** @type {{externalId:string, url:string|null}[]} */
  const out = []
  for (const ev of events) {
    if (ev.status === 'active' && ev.channelId === channelId && ev.anchor) out.push({ externalId: ev.anchor.externalId, url: ev.anchor.url })
  }
  return out
}

/**
 * Search tombstones (newest statusAt first). The query matches title, prompt,
 * anchor id / url case-insensitively.
 * @param {Iterable<TdEvent>} events
 * @param {{q?:string, offset?:number, limit?:number}} [opts]
 * @returns {{total:number, items:TdEvent[]}}
 */
export function searchTombstones(events, { q = '', offset = 0, limit = 50 } = {}) {
  const needle = normalizeText(q)
  const hits = Array.from(events)
    .filter((e) => e.status !== 'active')
    .filter((e) => {
      if (!needle) return true
      const hay = [e.title, e.prompt, e.detail, e.anchor?.externalId, e.anchor?.url].filter(Boolean).map((s) => normalizeText(/** @type {string} */ (s)))
      return hay.some((h) => h.includes(needle))
    })
    .sort((a, b) => (b.statusAt ?? 0) - (a.statusAt ?? 0) || (a.id < b.id ? -1 : 1))
  return { total: hits.length, items: hits.slice(offset, offset + limit) }
}

/**
 * Ids of tombstones whose statusAt is strictly before `before` (manual purge).
 * @param {Iterable<TdEvent>} events
 * @param {number} before
 * @returns {string[]}
 */
export function tombstonesBefore(events, before) {
  /** @type {string[]} */
  const out = []
  for (const e of events) if (e.status !== 'active' && (e.statusAt ?? 0) < before) out.push(e.id)
  return out
}

/** Window of the per-kind feedback numbers shown to the main agent. */
export const KIND_STATS_DAYS = 14

/**
 * @typedef {{shown:number, clicked:number, skipped:number, notInterested:number}} KindStats
 */

/**
 * Per-kind counts over the last `days` days, taken from the events themselves
 * (the feedback queue is emptied on delivery): `shown` = first displayed in the
 * window; `clicked`, `skipped`, `notInterested` = acted on in the window
 * (statusAt), whenever they were first shown. Events without a kind are reminders.
 * @param {Iterable<TdEvent>} events all events including tombstones
 * @param {number} now
 * @param {number} [days]
 * @returns {Record<EventKind, KindStats>}
 */
export function kindStats(events, now, days = KIND_STATS_DAYS) {
  const since = now - days * DAY
  /** @type {Record<EventKind, KindStats>} */
  const out = {
    reminder: { shown: 0, clicked: 0, skipped: 0, notInterested: 0 },
    discovery: { shown: 0, clicked: 0, skipped: 0, notInterested: 0 },
  }
  for (const e of events) {
    const s = out[eventKind(e)]
    if (e.firstShownAt !== null && e.firstShownAt >= since) s.shown++
    if (e.statusAt === null || e.statusAt < since) continue
    if (e.status === 'clicked') s.clicked++
    else if (e.status === 'skipped') e.statusReason === 'not-interested' ? s.notInterested++ : s.skipped++
  }
  return out
}

/**
 * How many discovery events in a row the user skipped (temporary skip or
 * not-interested), newest first; a click ends the run, so it counts 0 right
 * after one. Other endings (closed by the agent, anchor closed…) are neither:
 * they are passed over. For tuning how often discoveries are produced.
 * @param {Iterable<TdEvent>} events all events including tombstones
 * @returns {number}
 */
export function discoverySkipStreak(events) {
  const acted = Array.from(events)
    .filter((e) => eventKind(e) === 'discovery' && (e.status === 'clicked' || e.status === 'skipped'))
    .sort((a, b) => (b.statusAt ?? 0) - (a.statusAt ?? 0))
  let n = 0
  for (const e of acted) {
    if (e.status === 'clicked') break
    n++
  }
  return n
}
