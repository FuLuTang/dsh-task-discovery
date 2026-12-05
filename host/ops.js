// Store-level operations shared by the HTTP routes and (later) the main-agent
// tools: each runs one transaction combining pure core logic with logging.

import { createEvent, transitionEvent, tombstonesBefore, makeFeedback, recordShown, updateEvent, LIMITS, visibleTitle } from './core/events.js'
import { setList, syncWorkspaces, updateWorkspace } from './core/lists.js'
import { builtinConversationChannel, channelTombstone, CONVERSATION_CHANNEL_ID, newChannel, validateChannelFields } from './core/channels.js'
import { makeId } from './core/util.js'
import { pruneUsage, recordUsage, USAGE_KEEP_DAYS } from './core/budget.js'
import { BUILTIN_CLI_RULES, validateRulePattern } from './core/cli-allow.js'

/** @typedef {import('./store.js').Store} Store */

/** Feedback queue cap: the oldest entries are dropped and counted (told to the main agent on the next delivery). */
export const FEEDBACK_QUEUE_MAX = 100
/** @typedef {import('./core/types.js').TdConfig} TdConfig */
/** @typedef {import('./core/types.js').TdEvent} TdEvent */
/** @typedef {import('./core/types.js').TdChannel} TdChannel */
/** @typedef {{actor?:'ui'|'main-agent'|'system', turnSource?:'user'|'report'|'feedback'|'discovery'|'schedule'|null}} Actor */

/**
 * Create an event, or update the active event with the same anchor
 * (CONTRACT section 5).
 * @param {Store} store
 * @param {{input:unknown, scope:string, config:Pick<TdConfig,'listCap'>, position?:number, newId?:(p:string)=>string} & Actor} args
 */
export function createEventOp(store, { input, scope, config, position, newId = makeId, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const state = tx.state
    const res = createEvent({ input, scope, lists: state.lists, events: tx.events(), config, now: tx.now, id: newId('ev'), position })
    if (!res.ok) return res
    tx.putEvent(res.event)
    state.lists = res.lists
    tx.log({ actor, turnSource, target: 'event', targetId: res.event.id, action: res.updated ? 'update' : 'create', summary: `${res.updated ? 'same anchor' : scope}: ${res.event.title}` })
    return res.updated
      ? /** @type {const} */ ({ ok: true, event: res.event, updated: true })
      : /** @type {const} */ ({ ok: true, event: res.event, updated: false, relatedTombstones: res.relatedTombstones })
  })
}

/**
 * Edit an active event (marks it verified).
 * @param {Store} store
 * @param {{id:string, patch:unknown} & Actor} args
 */
export function updateEventOp(store, { id, patch, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const ev = tx.getEvent(id)
    if (!ev) return /** @type {const} */ ({ ok: false, code: 'not-found' })
    const res = updateEvent(ev, patch, tx.now)
    if (!res.ok) return res
    tx.putEvent(res.event)
    tx.log({ actor, turnSource, target: 'event', targetId: id, action: 'update', summary: res.event.title })
    return /** @type {const} */ ({ ok: true, event: res.event })
  })
}

/**
 * Move an active event to a tombstone state. Idempotent for tombstones.
 * Clicks and skips append a TdFeedback (not logged: high volume, not
 * configuration); closes are logged.
 * @param {Store} store
 * @param {{id:string, to:'clicked'|'skipped'|'invalid', reason?:import('./core/types.js').StatusReason, workspaceId?:string|null} & Actor} args
 */
export function transitionEventOp(store, { id, to, reason = null, workspaceId = null, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const ev = tx.getEvent(id)
    if (!ev) return /** @type {const} */ ({ ok: false, code: 'not-found' })
    const state = tx.state
    const res = transitionEvent({ event: ev, to, reason, lists: state.lists, now: tx.now })
    if (!res.ok) return res
    if (res.changed) {
      tx.putEvent(res.event)
      state.lists = res.lists
      if (to === 'invalid') tx.log({ actor, turnSource, target: 'event', targetId: id, action: 'close', summary: `${reason}: ${ev.title}` })
      else {
        state.feedbackQueue.push(makeFeedback({ event: ev, kind: to, scope: res.scope, workspaceId, now: tx.now, notInterested: reason === 'not-interested' }))
        const over = state.feedbackQueue.length - FEEDBACK_QUEUE_MAX
        if (over > 0) {
          state.feedbackQueue.splice(0, over)
          ;/** @type {any} */ (state).feedbackDropped = Number(/** @type {any} */ (state).feedbackDropped ?? 0) + over
        }
      }
    }
    return /** @type {const} */ ({ ok: true, event: res.event, changed: res.changed })
  })
}

/**
 * Record display facts for events returned to a session. Silent: no rev bump,
 * no SSE. Skips events already recorded today.
 * @param {Store} store
 * @param {{ids:string[], tz:import('./core/budget.js').TzOffset, now?:number}} args
 */
export async function recordShownOp(store, { ids, tz, now }) {
  const t = now ?? store.now()
  const due = ids.map((id) => store.getEvent(id)).filter((e) => e && recordShown(e, t, tz))
  if (!due.length || store.failure) return 0
  return store.transact((tx) => {
    let n = 0
    for (const id of ids) {
      const ev = tx.getEvent(id)
      const next = ev && recordShown(ev, tx.now, tz)
      if (next) {
        tx.putEvent(next)
        n++
      }
    }
    return n
  }, { now: t, silent: true })
}

/**
 * @param {Store} store
 * @param {{scope:string, eventIds:unknown, listCap:number} & Actor} args
 */
export function setListOp(store, { scope, eventIds, listCap, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const state = tx.state
    const eventsById = new Map(tx.events().map((e) => [e.id, e]))
    const res = setList(state.lists, scope, eventIds, { listCap, eventsById })
    if (!res.ok) return res
    const before = JSON.stringify(state.lists)
    state.lists = res.lists
    if (JSON.stringify(res.lists) !== before) {
      tx.log({ actor, turnSource, target: 'event', targetId: scope, action: 'reorder', summary: `${scope}: ${(/** @type {string[]} */ (eventIds)).length} items${res.moved.length ? `, moved ${res.moved.join(', ')}` : ''}` })
    }
    return /** @type {const} */ ({ ok: true })
  })
}

/**
 * @param {Store} store
 * @param {{id:string, patch:unknown, internal?:boolean} & Actor} args
 */
export function updateWorkspaceOp(store, { id, patch, internal = false, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const state = tx.state
    const res = updateWorkspace(state.lists, id, patch, { internal })
    if (!res.ok) return res
    state.lists = res.lists
    tx.log({ actor, turnSource, target: 'workspace', targetId: id, action: 'update', summary: `type=${res.workspace.type}` })
    return /** @type {const} */ ({ ok: true, workspace: res.workspace })
  })
}

/**
 * Merge the DSH workspace list. Active events of removed workspaces become
 * 'workspace-removed' tombstones.
 * @param {Store} store
 * @param {{workspaces:{id:string}[], internalIds?:Iterable<string>}} args
 */
export function syncWorkspacesOp(store, { workspaces, internalIds = [] }) {
  return store.transact((tx) => {
    const state = tx.state
    const res = syncWorkspaces(state.lists, workspaces, { internalIds })
    if (!res.changed) return res
    state.lists = res.lists
    for (const evId of res.removedEventIds) {
      const ev = tx.getEvent(evId)
      if (ev && ev.status === 'active') tx.putEvent({ ...ev, status: 'invalid', statusReason: 'workspace-removed', statusAt: tx.now })
    }
    for (const id of res.added) tx.log({ target: 'workspace', targetId: id, action: 'create', summary: 'workspace discovered' })
    for (const id of res.removed) tx.log({ target: 'workspace', targetId: id, action: 'delete', summary: 'workspace removed from DSH' })
    return res
  })
}

/**
 * Ensure the built-in conversation channel exists.
 * @param {Store} store
 */
export function ensureBuiltinChannelsOp(store) {
  const ch = store.getChannel(CONVERSATION_CHANNEL_ID)
  const needsMigration = ch && !(/** @type {any} */ (store.getState()).conversationToolsMigrated)
  if (ch && !needsMigration) return Promise.resolve(false)
  return store.transact((tx) => {
    const cur = tx.getChannel(CONVERSATION_CHANNEL_ID)
    if (!cur) {
      tx.putChannel(builtinConversationChannel(tx.now))
      tx.log({ target: 'channel', targetId: CONVERSATION_CHANNEL_ID, action: 'create', summary: 'built-in conversation channel' })
    } else if (cur.tools === null) {
      // Migration: the built-in channel no longer inherits every host tool by default.
      tx.putChannel({ ...cur, tools: [] })
      tx.log({ target: 'channel', targetId: CONVERSATION_CHANNEL_ID, action: 'update', summary: 'tool whitelist set to [] (only the plugin tools)' })
    }
    ;/** @type {any} */ (tx.state).conversationToolsMigrated = true
    return true
  })
}

/**
 * @param {Store} store
 * @param {{body:unknown, newId?:(p:string)=>string} & Actor} args
 */
export function createChannelOp(store, { body, newId = makeId, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const v = validateChannelFields(body, { partial: false, newScriptId: () => newId('sc') })
    if (!v.ok) return v
    const ch = newChannel({ id: newId('ch'), fields: v.fields, now: tx.now })
    // Created switched off: that switch is recorded too.
    if (v.fields.enabled === false) ch.enabledBy = actor === 'ui' ? 'user' : 'agent'
    tx.putChannel(ch)
    tx.log({ actor, turnSource, target: 'channel', targetId: ch.id, action: 'create', summary: ch.name })
    return /** @type {const} */ ({ ok: true, channel: ch })
  })
}

/**
 * @param {Store} store
 * @param {{id:string, body:unknown, newId?:(p:string)=>string} & Actor} args
 */
export function updateChannelOp(store, { id, body, newId = makeId, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const existing = tx.getChannel(id)
    if (!existing || existing.deleted) return /** @type {const} */ ({ ok: false, code: 'not-found' })
    const v = validateChannelFields(body, { partial: true, existing, newScriptId: () => newId('sc') })
    if (!v.ok) return v
    const next = { ...existing, ...v.fields }
    // Who switched it: the admin page is the user, a tool call is the main agent. Recorded, never enforced.
    if (Object.hasOwn(v.fields, 'enabled') && v.fields.enabled !== existing.enabled) next.enabledBy = actor === 'ui' ? 'user' : 'agent'
    tx.putChannel(next)
    const keys = Object.keys(v.fields)
    const action = keys.length === 1 && keys[0] === 'enabled' ? (next.enabled ? 'enable' : 'disable') : 'update'
    tx.log({ actor, turnSource, target: 'channel', targetId: id, action, summary: `changed ${keys.join(', ') || 'nothing'}` })
    return /** @type {const} */ ({ ok: true, channel: next })
  })
}

/**
 * Delete a channel: it becomes a tombstone that keeps only its id and name
 * (events and the change log refer to it). With `mergeInto`, its active
 * events (with their anchors) move to that channel first. The built-in
 * channel cannot be deleted (switch it off instead). Archiving the channel's
 * conversation and removing its files is the caller's part.
 * @param {Store} store
 * @param {{id:string, mergeInto?:string|null} & Actor} args
 * @returns {Promise<{ok:true, channel:TdChannel, moved:number} | {ok:false, code:string, message?:string}>}
 */
export function deleteChannelOp(store, { id, mergeInto = null, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const existing = tx.getChannel(id)
    if (!existing || existing.deleted) return /** @type {const} */ ({ ok: false, code: 'not-found' })
    if (existing.builtin) return /** @type {const} */ ({ ok: false, code: 'builtin-channel' })
    let moved = 0
    if (mergeInto) {
      const target = tx.getChannel(mergeInto)
      if (!target || target.deleted || mergeInto === id) return /** @type {const} */ ({ ok: false, code: 'invalid-input', message: `mergeInto ${mergeInto} is not another existing channel` })
      for (const e of tx.events()) {
        if (e.status !== 'active' || e.channelId !== id) continue
        tx.putEvent({ ...e, channelId: mergeInto })
        moved++
      }
    }
    tx.putChannel(channelTombstone(existing, tx.now))
    tx.log({ actor, turnSource, target: 'channel', targetId: id, action: 'delete', summary: mergeInto ? `${existing.name} (merged into ${mergeInto}; ${moved} events moved)` : existing.name })
    return /** @type {const} */ ({ ok: true, channel: existing, moved })
  })
}

/**
 * Move scripts (with their progress and last results) from one channel to
 * another. `rewriteArgv` maps each moved script's argv to its new form (file
 * paths under the target's directory); the caller copies the files.
 * @param {Store} store
 * @param {{from:string, to:string, scriptIds:string[], rewriteArgv?:(argv:string[])=>string[]} & Actor} args
 */
export function moveScriptsOp(store, { from, to, scriptIds, rewriteArgv = (a) => a, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const src = tx.getChannel(from)
    const dst = tx.getChannel(to)
    if (!src || src.deleted) return /** @type {const} */ ({ ok: false, code: 'not-found', message: `channel ${from} not found` })
    if (!dst || dst.deleted) return /** @type {const} */ ({ ok: false, code: 'not-found', message: `channel ${to} not found` })
    if (from === to) return /** @type {const} */ ({ ok: false, code: 'invalid-input', message: 'from and to are the same channel' })
    if (src.builtin === 'conversation' || dst.builtin === 'conversation') return /** @type {const} */ ({ ok: false, code: 'invalid-input', message: 'the built-in conversation channel has no scripts' })
    const ids = new Set(scriptIds)
    const moving = src.scripts.filter((sc) => ids.has(sc.id))
    const missing = [...ids].filter((sid) => !moving.some((sc) => sc.id === sid))
    if (missing.length) return /** @type {const} */ ({ ok: false, code: 'not-found', message: `scripts not in ${from}: ${missing.join(', ')}` })
    if (dst.scripts.some((sc) => ids.has(sc.id))) return /** @type {const} */ ({ ok: false, code: 'conflict', message: 'a script id already exists in the target' })
    const movedScripts = moving.map((sc) => ({ ...sc, argv: rewriteArgv([...sc.argv]) }))
    // Items those scripts found and nobody handled yet go along.
    const pendingMoved = src.pending.filter((p) => ids.has(p.scriptId))
    tx.putChannel({ ...src, scripts: src.scripts.filter((sc) => !ids.has(sc.id)), pending: src.pending.filter((p) => !ids.has(p.scriptId)) })
    tx.putChannel({ ...dst, scripts: [...dst.scripts, ...movedScripts], pending: [...dst.pending, ...pendingMoved] })
    tx.log({ actor, turnSource, target: 'channel', targetId: to, action: 'update', summary: `moved scripts ${[...ids].join(', ')} from ${from}` })
    return /** @type {const} */ ({ ok: true, scripts: movedScripts })
  })
}

/** Relays waiting for a valid main conversation; the oldest are dropped beyond this. */
export const RELAY_QUEUE_MAX = 50

/**
 * Queue a channel turn's result for a later main conversation.
 * @param {Store} store
 * @param {import('./core/types.js').TdRelay} relay
 */
export function queueRelayOp(store, relay) {
  return store.transact((tx) => {
    const st = /** @type {any} */ (tx.state)
    const q = Array.isArray(st.pendingRelays) ? st.pendingRelays : []
    q.push(relay)
    const over = q.length - RELAY_QUEUE_MAX
    if (over > 0) {
      q.splice(0, over)
      st.pendingRelaysDropped = Number(st.pendingRelaysDropped ?? 0) + over
    }
    st.pendingRelays = q
  }, { silent: true })
}

/**
 * Remove delivered relays (by id) and the drop count that was reported.
 * @param {Store} store
 * @param {{ids:string[], droppedTold?:number}} args
 */
export function takeRelaysOp(store, { ids, droppedTold = 0 }) {
  return store.transact((tx) => {
    const st = /** @type {any} */ (tx.state)
    const set = new Set(ids)
    st.pendingRelays = (Array.isArray(st.pendingRelays) ? st.pendingRelays : []).filter((r) => !set.has(r.id))
    st.pendingRelaysDropped = Math.max(0, Number(st.pendingRelaysDropped ?? 0) - droppedTold)
  }, { silent: true })
}

/**
 * Physically remove tombstones whose statusAt < before.
 * @param {Store} store
 * @param {{before:number} & Actor} args
 */
export function purgeTombstonesOp(store, { before, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const ids = tombstonesBefore(tx.events(), before)
    for (const id of ids) tx.deleteEvent(id)
    if (ids.length) tx.log({ actor, turnSource, target: 'tombstone', targetId: '*', action: 'purge', summary: `removed ${ids.length} before ${new Date(before).toISOString()}` })
    return { removed: ids.length }
  })
}

/**
 * Replace the main agent's notes (logged; not a display change).
 * @param {Store} store
 * @param {{text:string} & Actor} args
 */
export function writeNotesOp(store, { text, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const next = String(text ?? '')
    if (tx.state.notes === next) return false
    tx.state.notes = next
    tx.log({ actor, turnSource, target: 'notes', targetId: 'notes', action: 'update', summary: `${next.length} chars` })
    return true
  })
}

/**
 * Drop queued reports and/or feedback (debug / maintenance).
 * @param {Store} store
 * @param {{reports?:boolean, feedback?:boolean}} args
 */
export function clearQueuesOp(store, { feedback = false, relays = false }) {
  return store.transact((tx) => {
    const st = /** @type {any} */ (tx.state)
    const out = { feedback: feedback ? tx.state.feedbackQueue.length : 0, relays: relays ? (st.pendingRelays ?? []).length : 0 }
    if (feedback) tx.state.feedbackQueue = []
    if (relays) {
      st.pendingRelays = []
      st.pendingRelaysDropped = 0
    }
    return out
  }, { silent: true })
}

/**
 * Record a channel's conversation and/or activity timestamps. Silent: no
 * rev bump (bookkeeping, not display).
 * @param {Store} store
 * @param {{id:string, patch:Partial<Pick<TdChannel,'sessionId'|'sessionTitle'|'lastActivityAt'>>}} args
 */
export function patchChannelRuntimeOp(store, { id, patch }) {
  return store.transact((tx) => {
    const ch = tx.getChannel(id)
    if (!ch) return false
    tx.putChannel({ ...ch, ...patch })
    return true
  }, { silent: true })
}

/**
 * Patch runtime fields of the singleton state (session ids, timestamps).
 * @param {Store} store
 * @param {Partial<Pick<import('./core/types.js').TdState,'mainSessionId'|'mainWorkspaceId'|'mainLastActivityAt'|'mainLastCompactedAt'>>} patch
 */
export function patchStateRuntimeOp(store, patch) {
  return store.transact((tx) => {
    Object.assign(tx.state, patch)
  }, { silent: true })
}

/**
 * Add usage to today's bucket (and prune buckets past the retention).
 * @param {Store} store
 * @param {{delta:{calls?:number,inputTokens?:number,outputTokens?:number,cacheReadTokens?:number}, tz:import('./core/budget.js').TzOffset}} args
 */
export function recordUsageOp(store, { delta, tz }) {
  return store.transact((tx) => {
    tx.state.usage = pruneUsage(recordUsage(tx.state.usage, delta, tx.now, tz), USAGE_KEEP_DAYS + 5, tx.now, tz)
  }, { silent: true })
}

/**
 * Active events grouped by list for GET /queue.
 * @param {Store} store
 */
export function queueView(store) {
  const { lists } = store.getState()
  const pick = (/** @type {string[]} */ ids) => ids.map((id) => store.getEvent(id)).filter((e) => e && e.status === 'active')
  /** @type {Record<string, TdEvent[]>} */
  const workspaces = {}
  for (const [id, ws] of Object.entries(lists.workspaces)) workspaces[id] = /** @type {TdEvent[]} */ (pick(ws.eventIds))
  return { global: /** @type {TdEvent[]} */ (pick(lists.global)), workspaces }
}


/**
 * Revision 3 migration (once): channels used to own hidden side sessions;
 * they now map to subagents of the main conversation. Old session ids and
 * channel compaction bookkeeping are dropped; subagents are created when a
 * main conversation is bound.
 * @param {Store} store
 */
export function migrateRevision3Op(store) {
  if (/** @type {any} */ (store.getState()).revision3Migrated) return Promise.resolve(false)
  return store.transact((tx) => {
    for (const c of Array.from(tx.channels())) {
      const { lastCompactedAt: _l, ...rest } = /** @type {any} */ (c)
      tx.putChannel({ ...rest, sessionId: null, agentName: null, agentParentId: null })
    }
    const st = /** @type {any} */ (tx.state)
    delete st.reportQueue
    delete st.reportsDropped
    st.revision3Migrated = true
    tx.log({ target: 'channel', targetId: '*', action: 'update', summary: 'revision 3: channels become subagents of the main conversation; old channel sessions retired' })
    return true
  })
}

/**
 * An old title with its anchor link appended for revision 4: `[链接](url)`
 * when the url is a plain http(s) address, otherwise the url as plain text.
 * The visible length stays within the limit by shortening the old title.
 * Returns null when nothing sensible fits.
 * @param {string} title
 * @param {string} url
 */
export function titleWithLink(title, url) {
  const clean = /^https?:\/\/[^\s()\[\]]+$/.test(url)
  const suffix = clean ? ` [链接](${url})` : ` ${url}`
  const suffixVisible = clean ? 3 : suffix.length
  const room = LIMITS.title - suffixVisible
  if (room < 10) return null
  let base = title
  if (visibleTitle(base).length > room) base = `${base.slice(0, Math.max(1, room - 1))}…`
  const out = `${base}${suffix}`
  return visibleTitle(out).length <= LIMITS.title && out.length <= LIMITS.titleRaw ? out : null
}

/**
 * Revision 4 migration (once): channels are ordinary conversations in the
 * plugin workspace again. The revision-3 subagent records are dropped (their
 * session ids are subagents, not channel conversations); `enabledBy` starts
 * unknown; deleted channels become tombstones; an event's anchor link moves
 * into its title as `[link](url)` (items have no separate link any more);
 * an owed configuration request gets the new shape.
 * @param {Store} store
 */
export function migrateRevision4Op(store) {
  if (/** @type {any} */ (store.getState()).revision4Migrated) return Promise.resolve(false)
  return store.transact((tx) => {
    for (const c of Array.from(tx.channels())) {
      const { agentName: _a, agentParentId: _p, agentRecordedAt: _r, ...rest } = /** @type {any} */ (c)
      if (c.deleted) {
        tx.putChannel(channelTombstone(/** @type {any} */ (rest), tx.now))
        continue
      }
      tx.putChannel({ ...rest, sessionId: null, sessionTitle: null, enabledBy: rest.enabledBy ?? null })
    }
    for (const e of tx.events()) {
      const url = e.anchor?.url
      if (e.status !== 'active' || !url || e.title.includes(url)) continue
      const title = titleWithLink(e.title, url)
      if (title) tx.putEvent({ ...e, title })
    }
    const st = /** @type {any} */ (tx.state)
    if (st.kickoffPending) st.kickoffPending = { mainSessionId: st.kickoffPending.mainSessionId, mode: 'existing', at: st.kickoffPending.at ?? tx.now }
    if (!Array.isArray(st.pendingRelays)) st.pendingRelays = []
    st.revision4Migrated = true
    tx.log({ target: 'channel', targetId: '*', action: 'update', summary: 'revision 4: channels are ordinary conversations; subagent records dropped; anchor links moved into titles' })
    return true
  })
}

/**
 * Seed the built-in command rules the store has not seen yet (once each, so a
 * rule the user removed stays removed).
 * @param {Store} store
 */
export function ensureBuiltinCliRulesOp(store) {
  const st = /** @type {any} */ (store.getState())
  const seen = new Set(Array.isArray(st.cliBuiltinSeen) ? st.cliBuiltinSeen : [])
  const missing = BUILTIN_CLI_RULES.filter((r) => !seen.has(r.id))
  const stored = Array.isArray(st.cliRules) ? st.cliRules : []
  // A built-in rule still present but changed in this version is updated in place.
  const stale = BUILTIN_CLI_RULES.filter((b) => stored.some((/** @type {any} */ x) => x.id === b.id && x.source === 'builtin' && (x.pattern !== b.pattern || x.reason !== b.reason)))
  if (!missing.length && !stale.length) return Promise.resolve(false)
  return store.transact((tx) => {
    const s = /** @type {any} */ (tx.state)
    const rules = (Array.isArray(s.cliRules) ? s.cliRules : []).map((/** @type {any} */ x) => {
      const b = x.source === 'builtin' ? BUILTIN_CLI_RULES.find((r) => r.id === x.id) : null
      return b && (x.pattern !== b.pattern || x.reason !== b.reason) ? { ...x, pattern: b.pattern, reason: b.reason } : x
    })
    if (stale.length) tx.log({ target: 'cli', targetId: '*', action: 'update', summary: `built-in command rules updated: ${stale.map((r) => r.id).join(', ')}` })
    const seenNow = new Set(Array.isArray(s.cliBuiltinSeen) ? s.cliBuiltinSeen : [])
    for (const r of BUILTIN_CLI_RULES) {
      if (seenNow.has(r.id)) continue
      seenNow.add(r.id)
      if (!rules.some((/** @type {any} */ x) => x.id === r.id)) rules.push({ id: r.id, pattern: r.pattern, source: 'builtin', reason: r.reason, addedAt: tx.now })
    }
    s.cliRules = rules
    s.cliBuiltinSeen = [...seenNow]
    if (missing.length) tx.log({ target: 'cli', targetId: '*', action: 'create', summary: `built-in command rules: ${missing.map((r) => r.id).join(', ')}` })
    return true
  })
}

/**
 * Add a command rule (the main agent or the user).
 * @param {Store} store
 * @param {{pattern:unknown, reason:unknown, newId?:(p:string)=>string} & Actor} args
 */
export function addCliRuleOp(store, { pattern, reason, newId = makeId, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const v = validateRulePattern(pattern)
    if (!v.ok) return /** @type {const} */ ({ ok: false, code: 'invalid-input', message: v.message })
    if (typeof reason !== 'string' || !reason.trim()) return /** @type {const} */ ({ ok: false, code: 'invalid-input', message: 'reason must say why the command changes no outside state' })
    const s = /** @type {any} */ (tx.state)
    const rules = Array.isArray(s.cliRules) ? s.cliRules : []
    const existing = rules.find((/** @type {any} */ r) => r.pattern === pattern)
    if (existing) return /** @type {const} */ ({ ok: true, rule: existing, existed: true })
    if (rules.length >= 200) return /** @type {const} */ ({ ok: false, code: 'list-full', message: 'the command allowlist holds at most 200 rules' })
    const rule = { id: newId('cli'), pattern: /** @type {string} */ (pattern), source: actor === 'ui' ? 'user' : 'agent', reason: reason.trim().slice(0, 1000), addedAt: tx.now }
    s.cliRules = [...rules, rule]
    tx.log({ actor, turnSource, target: 'cli', targetId: rule.id, action: 'create', summary: `${rule.pattern} — ${rule.reason}`.slice(0, 300) })
    return /** @type {const} */ ({ ok: true, rule, existed: false })
  })
}

/**
 * Remove a command rule (built-ins included).
 * @param {Store} store
 * @param {{id:string} & Actor} args
 */
export function removeCliRuleOp(store, { id, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const s = /** @type {any} */ (tx.state)
    const rules = Array.isArray(s.cliRules) ? s.cliRules : []
    const rule = rules.find((/** @type {any} */ r) => r.id === id)
    if (!rule) return /** @type {const} */ ({ ok: false, code: 'not-found' })
    s.cliRules = rules.filter((/** @type {any} */ r) => r.id !== id)
    tx.log({ actor, turnSource, target: 'cli', targetId: id, action: 'delete', summary: rule.pattern.slice(0, 300) })
    return /** @type {const} */ ({ ok: true })
  })
}
