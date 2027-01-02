// Store-level operations shared by the HTTP routes and (later) the main-agent
// tools: each runs one transaction combining pure core logic with logging.

import { createEvent, CLOSE_REASONS, ACCEPTED_DOWN_REASONS, normalizeDownReason, transitionEvent, makeFeedback, hasOpenedLink, recordShown, updateEvent } from './core/events.js'
import { createLead, closeLead, setLeadEventId, pruneLeads } from './core/leads.js'
import { expireOffer, reviewGaps } from './core/gaps.js'
import { addToList, findScope, removeFromAllLists, setList, syncWorkspaces, updateWorkspace } from './core/lists.js'
import { builtinConversationChannel, builtinMachineChannel, channelTombstone, CONVERSATION_CHANNEL_ID, MACHINE_CHANNEL_ID, newChannel, validateChannelFields } from './core/channels.js'
import { makeId, HOUR } from './core/util.js'
import { advanceClock } from './core/due.js'
import { savingSchedule } from './core/slow-period.js'
import { normalizeConfig } from './core/config-schema.js'
import { computePace, markPresent, recordChange, recordVisit, recordClick, recordExposure, recordSupply, sameContent } from './core/pace.js'
import { NOTES_MAX, replaceSection } from './core/notes.js'
import { DEFAULT_BUDGET, dailyStatus, pruneUsage, recordUsage, systemTzOffset, USAGE_KEEP_DAYS } from './core/budget.js'
import { BUILTIN_CLI_RULES, validateRulePattern } from './core/cli-allow.js'
import { CLI_ERRORS, hasRuleReason } from './core/cli-pattern.js'

/** @typedef {import('./store.js').Store} Store */

// Rejected writes do not publish a store change.
const onFull = new WeakMap()
export function watchCapacity(store, count) {
  onFull.set(store, count)
  return () => onFull.delete(store)
}
function rejected(store, result, key) {
  if (result.code === 'list-full') {
    try { onFull.get(store)?.(key) } catch { /* telemetry is optional */ }
  }
  return result
}

/** Feedback queue cap: the oldest entries are dropped and counted (told to the main agent on the next delivery). */
export const FEEDBACK_QUEUE_MAX = 100
/** @typedef {import('./core/types.js').TdConfig} TdConfig */
/** @typedef {import('./core/types.js').TdEvent} TdEvent */
/** @typedef {import('./core/types.js').TdChannel} TdChannel */

export function currentPace(store, cfg, now, tz) {
  return computePace({ state: store.getState(), cfg, events: store.listEvents(), channels: store.listChannels(), leads: store.listLeads(), now, tz })
}

export function presenceOp(store, hourly = false) {
  if (hourly && store.getState().lastVisitHour === Math.floor(store.now() / HOUR)) return Promise.resolve()
  return store.transact(tx => {
    const cfg = tx.getConfig()
    if (hourly) recordVisit(tx.state, tx.now, cfg?.timeZone || systemTzOffset)
    markPresent(tx.state, tx.now, cfg?.investigationsPerDay !== 0, cfg?.timeZone || systemTzOffset)
  }, { silent: true })
}

const hasText = value => typeof value === 'string' && value.trim().length > 0

export function noteGapOp(store, { what, kind, gapId, sessionId, note }) {
  return store.transact(tx => {
    if (![what, sessionId, note].every(hasText) || (kind != null && !hasText(kind))) return { ok: false, code: 'invalid-input' }
    const gap = gapId == null ? {
      id: makeId('gap'), what: what.trim(), ...(kind && { kind: kind.trim() }), sightings: [], status: 'open', statusAt: tx.now,
    } : tx.getGap(gapId)
    if (!gap) return { ok: false, code: 'not-found' }
    if (gap.status !== 'open') return { ok: false, code: 'not-open' }
    gap.sightings.push({ at: tx.now, sessionId: sessionId.trim(), note: note.trim() })
    tx.putGap(gap)
    return { ok: true, gap }
  })
}

// Run in the same transaction as the read or decision; no extra timer or wake.
function currentOffer(tx) {
  const offered = tx.gaps().find(g => g.status === 'offered')
  if (!offered) return null
  const current = expireOffer(offered, tx.now)
  if (current === offered) return offered
  tx.putGap(current)
  tx.bumpRev()
  return null
}

export function reviewGapsOp(store) {
  return store.transact(tx => currentOffer(tx) ? [] : reviewGaps(tx.gaps(), tx.now))
}

export function setGapOp(store, { gapId, offer, status, reason }) {
  return store.transact(tx => {
    currentOffer(tx)
    const gap = tx.getGap(gapId)
    if (!gap) return { ok: false, code: 'not-found' }
    const visible = gap.status === 'offered'
    if (!visible && gap.status !== 'open') return { ok: false, code: 'not-open' }
    if (offer != null) {
      const { title, detail, prompt } = offer
      if (status != null || ![title, detail, prompt].every(hasText)) return { ok: false, code: 'invalid-input' }
      if (!reviewGaps(tx.gaps(), tx.now).some(g => g.id === gapId)) return { ok: false, code: 'offer-unavailable' }
      gap.offer = { title: title.trim(), detail: detail.trim(), prompt: prompt.trim() }
      gap.offeredAt = tx.now
      gap.status = 'offered'
    } else {
      if (!['resolved', 'dropped'].includes(status) || !hasText(reason)) return { ok: false, code: 'invalid-input' }
      gap.status = status
      gap.statusReason = reason.trim()
    }
    gap.statusAt = tx.now
    tx.putGap(gap)
    if (visible || offer) tx.bumpRev()
    return { ok: true, gap }
  })
}

export function gapOfferOp(store) {
  return store.transact(tx => {
    const gap = currentOffer(tx)
    if (!gap) return { offer: null }
    return { offer: { id: gap.id, ...gap.offer } }
  }, { silent: true })
}

export function respondGapOp(store, id, action) {
  return store.transact(tx => {
    if (!['shown', 'open', 'dismiss', 'not-interested'].includes(action)) return { ok: false, code: 'invalid-input' }
    const gap = currentOffer(tx)
    if (gap?.id !== id) return { ok: false, code: 'not-found' }
    if (action === 'shown') {
      if (gap.firstShownAt == null) tx.putGap({ ...gap, firstShownAt: tx.now })
      return { ok: true }
    }
    tx.putGap({ ...gap, status: action === 'open' ? 'accepted' : 'declined', statusAt: tx.now, statusReason: action })
    markPresent(tx.state, tx.now, tx.getConfig()?.investigationsPerDay !== 0, tx.getConfig()?.timeZone || systemTzOffset)
    tx.bumpRev()
    return { ok: true }
  })
}

export function recordReportOp(store, relay, nothingNew) {
  return store.transact(tx => {
    const ch = tx.getChannel(relay.channelId)
    if (!ch || ch.deleted) return
    const state = tx.state
    const fresh = !nothingNew && Boolean(relay.text.trim())
    if (!ch.scripts.length && !ch.builtin && !relay.error) recordSupply(state, ch.id, tx.now, fresh, tx.getConfig()?.timeZone || systemTzOffset)
    // A successful empty check is still a read. Partial text from a failed turn is not.
    if (fresh || !relay.error) tx.putChannel({ ...ch,
      ...(!relay.error ? { lastReadAt: Math.max(ch.lastReadAt ?? 0, relay.at) } : {}),
      ...(fresh ? { lastNewReportAt: relay.at } : {}),
    })
    if (!fresh) return
    // Keep a bounded digest, not a second copy of the conversation history.
    if (tx.getConfig()?.investigationsPerDay === 0) return
    const report = { channelId: ch.id, name: ch.name, at: relay.at, text: relay.text.slice(0, 480) }
    state.awayReports = [...(state.awayReports ?? []), report].slice(-40)
  }, { silent: true })
}
/** @typedef {{actor?:'ui'|'main-agent'|'system', turnSource?:'user'|'report'|'feedback'|'discovery'|'schedule'|'review'|null}} Actor */

/**
 * Create an event, or update the active event with the same anchor
 * (CONTRACT section 5).
 * @param {Store} store
 * @param {{input:unknown, scope:string, config:Pick<TdConfig,'listCap'>, position?:number, newId?:(p:string)=>string} & Actor} args
 */
export function createEventOp(store, { input, scope, config, position, newId = makeId, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const state = tx.state
    if (actor === 'main-agent') checkListTarget(state.lists, scope)
    const res = createEvent({ input, scope, lists: state.lists, events: tx.events(), config, now: tx.now, id: newId('ev'), position })
    if (!res.ok) return rejected(store, res, 'list_full_rejects')
    if (!res.updated && turnSource) res.event.origin = turnSource
    const restored = !res.updated && res.relatedTombstones.some(ref => sameContent(res.event, tx.getEvent(ref.id)))
    if (!restored) recordChange(state, res.event, tx.getEvent(res.event.id), tx.now)
    tx.putEvent(res.event)
    state.lists = res.lists
    tx.log({ actor, turnSource, target: 'event', targetId: res.event.id, action: res.updated ? 'update' : 'create', summary: `${res.updated ? 'same anchor' : scope}: ${res.event.title}` })
    return res.updated
      ? /** @type {const} */ ({ ok: true, event: res.event, updated: true })
      : /** @type {const} */ ({ ok: true, event: res.event, updated: false, relatedTombstones: res.relatedTombstones })
  })
}

/** @param {import('./core/types.js').TdLists} lists @param {string} scope */
function checkListTarget(lists, scope) {
  if (scope === 'global') return
  const ws = lists.workspaces[scope]
  if (ws && !(ws.classified && ws.type === 'dedicated')) throw new Error('This workspace does not display its own list. Use global or a classified dedicated workspace.')
}

/**
 * Edit an active event (marks it verified).
 * @param {Store} store
 * @param {{id:string, patch:unknown, scope?:string, listCap?:number} & Actor} args
 */
export function updateEventOp(store, { id, patch, scope, listCap, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const ev = tx.getEvent(id)
    if (!ev) return /** @type {const} */ ({ ok: false, code: 'not-found' })
    if (scope !== undefined) checkListTarget(tx.state.lists, scope)
    const res = updateEvent(ev, patch, tx.now)
    if (!res.ok) return res
    if (scope !== undefined && findScope(tx.state.lists, id) !== scope) {
      const moved = addToList(removeFromAllLists(tx.state.lists, id).lists, scope, id, { listCap })
      if (!moved.ok) return rejected(store, moved, 'list_full_rejects')
      tx.state.lists = moved.lists
    }
    recordChange(tx.state, res.event, ev, tx.now)
    tx.putEvent(res.event)
    tx.log({ actor, turnSource, target: 'event', targetId: id, action: 'update', summary: res.event.title })
    return /** @type {const} */ ({ ok: true, event: res.event })
  })
}

/** @param {import('./core/types.js').TdState} state @param {import('./core/types.js').TdFeedback} feedback */
function enqueueFeedback(state, feedback) {
  state.feedbackQueue.push(feedback)
  const over = state.feedbackQueue.length - FEEDBACK_QUEUE_MAX
  if (over > 0) {
    state.feedbackQueue.splice(0, over)
    state.feedbackDropped += over
  }
}

/**
 * Move an active event to a tombstone state. Idempotent for tombstones.
 * Clicks and skips append a TdFeedback (not logged: high volume, not
 * configuration); closes are logged.
 * @param {Store} store
 * @param {{id:string, to:'clicked'|'skipped'|'invalid', reason?:import('./core/types.js').StatusReason, closeReason?:TdEvent['closeReason'], workspaceId?:string|null} & Actor} args
 */
export function transitionEventOp(store, { id, to, reason = null, closeReason, workspaceId = null, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const ev = tx.getEvent(id)
    if (!ev) return /** @type {const} */ ({ ok: false, code: 'not-found' })
    const state = tx.state
    const res = transitionEvent({ event: ev, to, reason, lists: state.lists, now: tx.now })
    if (!res.ok) return res
    if (to !== 'invalid') markPresent(state, tx.now, tx.getConfig()?.investigationsPerDay !== 0, tx.getConfig()?.timeZone || systemTzOffset)
    if (res.changed) {
      if (to === 'clicked') recordClick(state, tx.now, tx.getConfig()?.timeZone || systemTzOffset)
      if (reason === 'not-interested') res.event.downContext = { scope: res.scope ?? 'global', workspaceId }
      if (to === 'clicked') res.event.clickContext = { scope: res.scope ?? 'global', workspaceId }
      if (reason === 'closed-by-agent' && closeReason && CLOSE_REASONS.includes(closeReason)) res.event.closeReason = closeReason
      tx.putEvent(res.event)
      state.lists = res.lists
      if (to === 'invalid') tx.log({ actor, turnSource, target: 'event', targetId: id, action: 'close', summary: `${reason}: ${ev.title}` })
      else enqueueFeedback(state, makeFeedback({ event: ev, kind: to, scope: res.scope, workspaceId, now: tx.now, notInterested: reason === 'not-interested' }))
    }
    return /** @type {const} */ ({ ok: true, event: res.event, changed: res.changed })
  })
}

/** Append the user's explanation once without counting another dismissal.
 * @param {Store} store @param {{id:string, reason:string}} args */
export function reasonOp(store, { id, reason }) {
  reason = normalizeDownReason(reason)
  return store.transact(tx => {
    const invalid = { ok: false, code: 'invalid-input' }
    if (!hasText(id) || !ACCEPTED_DOWN_REASONS.includes(reason)) return invalid
    const ev = tx.getEvent(id)
    if (!ev) return { ok: false, code: 'not-found' }
    if (ev.status !== 'skipped' || ev.statusReason !== 'not-interested') return invalid
    if (ev.downReason) return ev.downReason === reason ? { ok: true } : invalid
    const event = { ...ev, downReason: reason }
    tx.putEvent(event)
    // Delivery removes exact snapshots only. A reason added mid-wake survives that removal.
    const pending = tx.state.feedbackQueue.find(f => f.eventId === id && f.reason === 'not-interested')
    if (pending) pending.downReason = reason
    else {
      const { scope = null, workspaceId = null } = event.downContext ?? {}
      const feedback = makeFeedback({ event, kind: 'skipped', scope, workspaceId, now: tx.now, notInterested: true })
      enqueueFeedback(tx.state, { ...feedback, reasonOnly: true })
    }
    return { ok: true }
  })
}

// Local product feedback is independent of permission to send analytics.
export async function observeOp(store, { id, action, tz, sent, sent_chars_added, sent_chars_removed }) {
  if (action === 'seen') {
    await recordShownOp(store, { ids: [id], tz })
    return { ok: true }
  }
  return store.transact(tx => {
    const event = tx.getEvent(id)
    if (!event) return { ok: false, code: 'not-found' }
    if (action === 'link_click' && event.status === 'active' && !hasOpenedLink(event)) {
      const opened = { ...event, linkOpenedAt: tx.now }
      tx.putEvent(opened)
      const scope = findScope(tx.state.lists, id)
      enqueueFeedback(tx.state, makeFeedback({ event: opened, kind: 'link_click', scope, workspaceId: null, now: tx.now }))
    }
    if (action === 'sent' && sent === true && event.status === 'clicked' && !event.sentAfterClick) {
      tx.putEvent({ ...event, sentAfterClick: true })
      const result = { sent: true }
      if ([sent_chars_added, sent_chars_removed].every(n => Number.isSafeInteger(n) && n >= 0)) {
        Object.assign(result, { sent_chars_added, sent_chars_removed })
      }
      const pending = tx.state.feedbackQueue.find(f => f.eventId === id && f.kind === 'clicked')
      if (pending) Object.assign(pending, result)
      else {
        const { scope = null, workspaceId = null } = event.clickContext ?? {}
        const feedback = makeFeedback({ event, kind: 'clicked', scope, workspaceId, now: tx.now })
        enqueueFeedback(tx.state, { ...feedback, ...result, sentOnly: true })
      }
    }
    return { ok: true }
  }, { silent: true })
}

/**
 * Record confirmed visibility. Silent: no rev bump,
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
    if (n) recordExposure(tx.state, tx.now, tx.getConfig()?.timeZone || tz)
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
    if (actor === 'main-agent') checkListTarget(state.lists, scope)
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
 * @param {{id:string, patch:unknown, internal?:boolean, sessionCount?:number} & Actor} args
 */
export function updateWorkspaceOp(store, { id, patch, internal = false, sessionCount, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const state = tx.state
    const setBy = actor === 'ui' ? 'user' : actor === 'main-agent' ? 'agent' : 'channel'
    const res = updateWorkspace(state.lists, id, patch, { internal, setBy, sessionCount })
    if (!res.ok) return res
    state.lists = res.lists
    tx.log({ actor, turnSource, target: 'workspace', targetId: id, action: 'update', summary: `type=${res.workspace.type}` })
    return /** @type {const} */ ({ ok: true, workspace: res.workspace })
  })
}

/**
 * A real edit already reset the counter in updateWorkspace. Only advance
 * unchanged checks, using the count the channel actually received.
 * @param {Store} store
 * @param {{id:string, base:number, step:number, sessionCount:number}[]} checks
 */
export function finishWorkspaceChecksOp(store, checks) {
  return store.transact(tx => {
    for (const { id, base, step, sessionCount } of checks) {
      const ws = tx.state.lists.workspaces[id]
      if (ws?.recheck?.base === base && ws.recheck.step === step) {
        ws.recheck = { base: sessionCount, step: step * 2 }
      }
    }
  })
}

/**
 * Merge the DSH workspace list. Active events of removed workspaces become
 * 'workspace-removed' tombstones.
 * @param {Store} store
 * @param {{workspaces:{id:string, sessionCount?:number}[], internalIds?:Iterable<string>}} args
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
 * Add missing built-in channels on install or upgrade.
 * @param {Store} store
 */
export function ensureBuiltinChannelsOp(store) {
  if (store.getChannel(CONVERSATION_CHANNEL_ID) && store.getChannel(MACHINE_CHANNEL_ID)) return Promise.resolve(false)
  return store.transact((tx) => {
    for (const channel of [builtinConversationChannel(tx.now), builtinMachineChannel(tx.now)]) {
      if (tx.getChannel(channel.id)) continue
      tx.putChannel(channel)
      tx.log({ target: 'channel', targetId: channel.id, action: 'create', summary: `built-in ${channel.builtin} channel` })
    }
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
    const clock = tx.state.paceClock
    if (clock) {
      const schedule = savingSchedule(normalizeConfig(tx.getConfig()).config, tx.state)
      tx.state.paceRates.channels[ch.id] = { createdSlot: advanceClock(clock, tx.now, clock.rate, schedule).elapsed }
    }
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
    if (tx.state.awayReports) tx.state.awayReports = tx.state.awayReports.filter(r => r.channelId !== id)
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
export const RELAY_QUEUE_MAX = 256

/**
 * Queue a channel turn's result for a later main conversation.
 * @param {Store} store
 * @param {import('./core/types.js').TdRelay} relay
 */
export function queueRelayOp(store, relay) {
  return store.transact((tx) => {
    const st = tx.state
    const q = st.pendingRelays
    const schedule = savingSchedule(normalizeConfig(tx.getConfig()).config, st)
    const clock = st.paceClock
    if (schedule && !relay.quiet && !relay.background && !relay.urgent) {
      relay = { ...relay, queuedSlot: advanceClock(clock, tx.now, clock?.rate ?? 1, schedule).elapsed }
    }
    q.push(relay)
    const over = q.length - RELAY_QUEUE_MAX
    if (over > 0) {
      q.splice(0, over)
      st.pendingRelaysDropped += over
    }
  }, { silent: true })
}

/**
 * Remove delivered relays (by id) and the drop count that was reported.
 * @param {Store} store
 * @param {{ids:string[], droppedTold?:number}} args
 */
export function takeRelaysOp(store, { ids, droppedTold = 0 }) {
  return store.transact((tx) => {
    const st = tx.state
    const set = new Set(ids)
    st.pendingRelays = st.pendingRelays.filter((r) => !set.has(r.id))
    st.pendingRelaysDropped = Math.max(0, st.pendingRelaysDropped - droppedTold)
  }, { silent: true })
}

/**
 * Physically remove tombstones whose statusAt < before.
 * @param {Store} store
 * @param {{before:number} & Actor} args
 */
export function purgeTombstonesOp(store, { before, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const ids = tx.purgeTombstones(before)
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
 * Replace one section of the main agent's notes (see core/notes.js); the
 * other sections stay as they are. Refused when the whole notes would exceed
 * NOTES_MAX.
 * @param {Store} store
 * @param {{section:string, text:string} & Actor} args
 * @returns {Promise<{ok:true, action:string, length:number}|{ok:false, code:'too-long', length:number}>}
 */
export function writeNotesSectionOp(store, { section, text, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const cur = String(tx.state.notes ?? '')
    const { text: next, action } = replaceSection(cur, section, text)
    if (next.length > NOTES_MAX) return { ok: false, code: 'too-long', length: next.length }
    if (next !== cur) {
      tx.state.notes = next
      tx.log({ actor, turnSource, target: 'notes', targetId: 'notes', action: 'update', summary: `section "${String(section).trim()}" ${action}, ${next.length} chars` })
    }
    return { ok: true, action, length: next.length }
  })
}

/**
 * Drop queued feedback and/or relays (debug / maintenance).
 * @param {Store} store
 * @param {{feedback?:boolean, relays?:boolean}} args
 */
export function clearQueuesOp(store, { feedback = false, relays = false }) {
  return store.transact((tx) => {
    const st = tx.state
    const out = { feedback: feedback ? st.feedbackQueue.length : 0, relays: relays ? st.pendingRelays.length : 0 }
    if (feedback) st.feedbackQueue = []
    if (relays) {
      st.pendingRelays = []
      st.pendingRelaysDropped = 0
    }
    return out
  }, { silent: true })
}

/**
 * Put a new lead in the pool (status open). A full pool is rejected with the
 * open leads.
 * @param {Store} store
 * @param {{input:unknown, newId?:(p:string)=>string} & Actor} args
 */
export function addLeadOp(store, { input, newId = makeId, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const leads = tx.leads()
    const res = createLead({ input, leads, now: tx.now, id: newId('ld') })
    if (!res.ok) return rejected(store, res, 'leads_full_hits')
    tx.setLeads([...leads, res.lead])
    tx.log({ actor, turnSource, target: 'lead', targetId: res.lead.id, action: 'create', summary: res.lead.question })
    return /** @type {const} */ ({ ok: true, lead: res.lead })
  })
}

/**
 * Close an open lead with its outcome and conclusion. Closed leads beyond
 * the keep limit are cut in the same write.
 * @param {Store} store
 * @param {{id:string, outcome:unknown, conclusion:unknown} & Actor} args
 */
export function closeLeadOp(store, { id, outcome, conclusion, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const lead = tx.getLead(id)
    if (!lead) return /** @type {const} */ ({ ok: false, code: 'not-found' })
    const res = closeLead({ lead, outcome, conclusion, now: tx.now })
    if (!res.ok) return res
    tx.setLeads(pruneLeads(tx.leads().map((l) => (l.id === id ? res.lead : l))))
    tx.log({ actor, turnSource, target: 'lead', targetId: id, action: 'close', summary: `${res.lead.outcome}: ${lead.question}` })
    return /** @type {const} */ ({ ok: true, lead: res.lead })
  })
}

/**
 * Record the suggestion made from a lead (the event must exist).
 * @param {Store} store
 * @param {{id:string, eventId:string} & Actor} args
 */
export function setLeadEventOp(store, { id, eventId, actor = 'system', turnSource = null }) {
  return store.transact((tx) => {
    const lead = tx.getLead(id)
    if (!lead) return /** @type {const} */ ({ ok: false, code: 'not-found' })
    const res = setLeadEventId(lead, eventId)
    if (!res.ok) return res
    if (!tx.getEvent(eventId)) return /** @type {const} */ ({ ok: false, code: 'not-found', message: `event ${eventId} not found` })
    tx.setLeads(tx.leads().map((l) => (l.id === id ? res.lead : l)))
    tx.log({ actor, turnSource, target: 'lead', targetId: id, action: 'update', summary: `event ${eventId}: ${lead.question}` })
    return /** @type {const} */ ({ ok: true, lead: res.lead })
  })
}

/**
 * Record a channel's conversation and/or activity timestamps. Silent: no
 * rev bump (bookkeeping, not display).
 * @param {Store} store
 * @param {{id:string, patch:Partial<Pick<TdChannel,'sessionId'|'sessionTitle'|'lastActivityAt'|'lastNewReportAt'|'lastReadAt'>>}} args
 */
export function patchChannelRuntimeOp(store, { id, patch }) {
  return store.transact((tx) => {
    const ch = tx.getChannel(id)
    if (!ch) return false
    if (patch.lastReadAt != null) patch = { ...patch, lastReadAt: Math.max(ch.lastReadAt ?? 0, patch.lastReadAt) }
    tx.putChannel({ ...ch, ...patch })
    return true
  }, { silent: true })
}

/**
 * Write a plugin event into the change log (e.g. the chosen models became
 * unavailable, or available again), so the settings page shows it.
 * @param {Store} store
 * @param {{targetId:string, action:string, summary:string}} args
 */
export function logPluginEventOp(store, { targetId, action, summary }) {
  return store.transact((tx) => {
    tx.log({ actor: 'system', target: 'config', targetId, action, summary })
    tx.bumpRev()
  })
}

/**
 * Patch runtime fields of the singleton state (session ids, timestamps).
 * @param {Store} store
 * @param {Partial<Pick<import('./core/types.js').TdState,'mainSessionId'|'mainWorkspaceId'|'mainLastActivityAt'|'mainLastCompactedAt'|'uiLocale'>>} patch
 */
export function patchStateRuntimeOp(store, patch) {
  return store.transact((tx) => {
    Object.assign(tx.state, patch)
  }, { silent: true })
}

// A charge can land after the last heartbeat before midnight. Commit the
// recovery boundary with it, including charges for main compaction.
function chargeUsage(tx, sample, at, tz) {
  const cfg = tx.getConfig()
  const zone = cfg.timeZone || tz
  const s = tx.state
  s.usage = pruneUsage(recordUsage(s.usage, sample, at, zone), USAGE_KEEP_DAYS + 5, tx.now, zone)
  const day = dailyStatus(s.usage, cfg.budgetUnits ?? DEFAULT_BUDGET, at, zone)
  if (day.exhausted && day.resetsAt > (s.exhaustedUntil ?? 0)) s.exhaustedUntil = day.resetsAt
}

/** @param {Store} store
 * @param {import('./core/types.js').TdCompaction} row
 * @param {{chargeAt?:number,tz?:import('./core/budget.js').TzOffset,extraDay?:string,delta?:object|null}} [usage] */
export function recordCompactionOp(store, row, { chargeAt, tz = systemTzOffset, extraDay, delta } = {}) {
  return store.transact(tx => {
    const s = tx.state
    const prev = s.lastCompaction
    // The same idle check runs every heartbeat. Log a decision once per quiet period.
    if (row.source === 'auto' && row.status === 'skipped' && prev?.source === 'auto' &&
        prev.reason === row.reason && prev.beforeTokens === row.beforeTokens && prev.at >= (s.mainLastActivityAt ?? 0)) return
    s.lastCompaction = row
    if (row.target === 'main' && row.status === 'success') s.mainLastCompactedAt = row.at
    if (extraDay) s.extraCompactionDay = extraDay
    if (chargeAt !== undefined) {
      const sample = delta ?? { source: 'compaction', calls: 1, compactions: 1, unknown: 1 }
      chargeUsage(tx, sample, chargeAt, tz)
    }
    const detail = row.error ?? row.reason ?? `${row.beforeTokens ?? '?'} → ${row.afterTokens ?? '?'} tokens`
    tx.log({ at: row.at, target: 'compaction', targetId: row.target, action: row.status, compaction: row,
      summary: `${row.source} ${row.status}: ${detail}` })
    tx.bumpRev()
  })
}

/**
 * Add usage to today's bucket (and prune buckets past the retention).
 * @param {Store} store
 * @param {{delta:Partial<import('./core/types.js').TdUsageDay> & {source?:string}, at?:number, tz:import('./core/budget.js').TzOffset}} args
 */
export function recordUsageOp(store, { delta, tz, at }) {
  return store.transact((tx) => {
    chargeUsage(tx, delta, at ?? tx.now, tz)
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
 * Seed the built-in command rules the store has not seen yet (once each, so a
 * rule the user removed stays removed).
 * @param {Store} store
 */
export function ensureBuiltinCliRulesOp(store) {
  const st = store.getState()
  const missing = BUILTIN_CLI_RULES.filter((r) => !st.cliBuiltinSeen.includes(r.id))
  // A built-in rule still present but changed in this version is updated in place.
  const stale = BUILTIN_CLI_RULES.filter((b) => st.cliRules.some((x) => x.id === b.id && x.source === 'builtin' && (x.pattern !== b.pattern || x.reason !== b.reason)))
  if (!missing.length && !stale.length) return Promise.resolve(false)
  return store.transact((tx) => {
    const s = tx.state
    const rules = s.cliRules.map((x) => {
      const b = stale.find((r) => r.id === x.id)
      return b && x.source === 'builtin' ? { ...x, pattern: b.pattern, reason: b.reason } : x
    })
    if (stale.length) tx.log({ target: 'cli', targetId: '*', action: 'update', summary: `built-in command rules updated: ${stale.map((r) => r.id).join(', ')}` })
    for (const r of missing) {
      if (!rules.some((x) => x.id === r.id)) rules.push({ id: r.id, pattern: r.pattern, source: 'builtin', reason: r.reason, addedAt: tx.now })
    }
    s.cliRules = rules
    s.cliBuiltinSeen = [...s.cliBuiltinSeen, ...missing.map((r) => r.id)]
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
    if (!v.ok) return /** @type {const} */ ({ ...v, code: 'invalid-input' })
    if (!hasRuleReason(reason)) return /** @type {const} */ ({ ok: false, code: 'invalid-input', reasonCode: CLI_ERRORS.reasonEmpty, message: 'reason must say why the command changes no outside state' })
    const s = tx.state
    const rules = s.cliRules
    const existing = rules.find((r) => r.pattern === pattern)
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
    const s = tx.state
    const rule = s.cliRules.find((r) => r.id === id)
    if (!rule) return /** @type {const} */ ({ ok: false, code: 'not-found' })
    s.cliRules = s.cliRules.filter((r) => r.id !== id)
    tx.log({ actor, turnSource, target: 'cli', targetId: id, action: 'delete', summary: rule.pattern.slice(0, 300) })
    return /** @type {const} */ ({ ok: true })
  })
}
