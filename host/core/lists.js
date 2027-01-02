// Ordered event lists, display rule (CONTRACT section 3) and workspace sync.
// Invariant kept by these helpers: every id in any list is an active event, no
// id appears twice across all lists, and no list exceeds listCap.

import { isPlainObject } from './util.js'

/** @typedef {import('./types.js').TdLists} TdLists */
/** @typedef {import('./types.js').TdWorkspace} TdWorkspace */
/** @typedef {import('./types.js').TdEvent} TdEvent */
/** @typedef {import('./types.js').TdChannel} TdChannel */
/** @typedef {import('./types.js').TdConfig} TdConfig */
/** @typedef {import('./types.js').ItemView} ItemView */
/** @typedef {import('./types.js').WorkspaceType} WorkspaceType */
/** @typedef {import('./types.js').PluginState} PluginState */

export const GLOBAL_SCOPE = 'global'
export const WORKSPACE_TYPES = /** @type {const} */ (['dedicated', 'general', 'excluded'])
export const DEFAULT_ITEM_ICON = 'sparkles'
export const MAX_DESCRIPTION_LENGTH = 2000

/** @returns {TdLists} */
export function emptyLists() {
  return { global: [], workspaces: {} }
}

/**
 * @param {string} id
 * @param {Partial<TdWorkspace>} [init]
 * @returns {TdWorkspace}
 */
export function newWorkspaceEntry(id, init = {}) {
  return {
    id,
    type: init.type ?? 'general',
    description: init.description ?? '',
    classified: init.classified ?? false,
    ...(init.setBy && { setBy: init.setBy }),
    ...(init.recheck && { recheck: init.recheck }),
    eventIds: init.eventIds ? [...init.eventIds] : [],
  }
}

/**
 * The id list of a scope, or null when the scope is unknown.
 * @param {TdLists} lists
 * @param {string} scope 'global' or a workspace id
 * @returns {string[]|null}
 */
export function getList(lists, scope) {
  if (scope === GLOBAL_SCOPE) return lists.global
  const ws = Object.hasOwn(lists.workspaces, scope) ? lists.workspaces[scope] : undefined
  return ws ? ws.eventIds : null
}

/**
 * Scope that currently holds an event, or null.
 * @param {TdLists} lists
 * @param {string} eventId
 * @returns {string|null}
 */
export function findScope(lists, eventId) {
  if (lists.global.includes(eventId)) return GLOBAL_SCOPE
  for (const ws of Object.values(lists.workspaces)) if (ws.eventIds.includes(eventId)) return ws.id
  return null
}

/**
 * Copy of lists with the given scope's ids replaced (no validation).
 * @param {TdLists} lists
 * @param {string} scope
 * @param {string[]} ids
 * @returns {TdLists}
 */
function withList(lists, scope, ids) {
  if (scope === GLOBAL_SCOPE) return { ...lists, global: ids }
  return { ...lists, workspaces: { ...lists.workspaces, [scope]: { ...lists.workspaces[scope], eventIds: ids } } }
}

/**
 * Remove an event id from every list.
 * @param {TdLists} lists
 * @param {string} eventId
 * @returns {{lists:TdLists, removed:boolean}}
 */
export function removeFromAllLists(lists, eventId) {
  let removed = false
  const global = lists.global.filter((id) => (id === eventId ? ((removed = true), false) : true))
  /** @type {Record<string,TdWorkspace>} */
  const workspaces = {}
  for (const [key, ws] of Object.entries(lists.workspaces)) {
    if (ws.eventIds.includes(eventId)) {
      removed = true
      workspaces[key] = { ...ws, eventIds: ws.eventIds.filter((id) => id !== eventId) }
    } else workspaces[key] = ws
  }
  return { lists: removed ? { global, workspaces } : lists, removed }
}

/**
 * Insert an event id into a scope.
 * @param {TdLists} lists
 * @param {string} scope
 * @param {string} eventId
 * @param {{listCap:number, position?:number}} opts position defaults to the end
 * @returns {{ok:true, lists:TdLists} | {ok:false, code:'unknown-scope'|'list-full'|'already-listed'}}
 */
export function addToList(lists, scope, eventId, { listCap, position }) {
  const current = getList(lists, scope)
  if (!current) return { ok: false, code: 'unknown-scope' }
  if (findScope(lists, eventId) !== null) return { ok: false, code: 'already-listed' }
  if (current.length >= listCap) return { ok: false, code: 'list-full' }
  const next = [...current]
  const at = position === undefined ? next.length : Math.max(0, Math.min(next.length, Math.trunc(position)))
  next.splice(at, 0, eventId)
  return { ok: true, lists: withList(lists, scope, next) }
}

/**
 * Replace the order (and membership) of one scope.
 *
 * Ids listed here that live in another scope are moved here. Ids dropped from
 * this scope are rejected (`missing-ids`), because an active event must stay
 * in exactly one list; close it or move it elsewhere instead.
 * @param {TdLists} lists
 * @param {string} scope
 * @param {unknown} eventIds
 * @param {{listCap:number, eventsById:Map<string,TdEvent>|Record<string,TdEvent>}} opts
 * @returns {{ok:true, lists:TdLists, moved:string[]}
 *   | {ok:false, code:'unknown-scope'|'invalid-ids'|'duplicate-ids'|'not-active'|'list-full'|'missing-ids', ids?:string[]}}
 */
export function setList(lists, scope, eventIds, { listCap, eventsById }) {
  const current = getList(lists, scope)
  if (!current) return { ok: false, code: 'unknown-scope' }
  if (!Array.isArray(eventIds) || !eventIds.every((id) => typeof id === 'string')) return { ok: false, code: 'invalid-ids' }
  const ids = /** @type {string[]} */ (eventIds)
  const seen = new Set()
  const dups = ids.filter((id) => (seen.has(id) ? true : (seen.add(id), false)))
  if (dups.length) return { ok: false, code: 'duplicate-ids', ids: dups }
  const lookup = (/** @type {string} */ id) =>
    eventsById instanceof Map ? eventsById.get(id) : Object.hasOwn(eventsById, id) ? eventsById[id] : undefined
  const inactive = ids.filter((id) => lookup(id)?.status !== 'active')
  if (inactive.length) return { ok: false, code: 'not-active', ids: inactive }
  if (ids.length > listCap) return { ok: false, code: 'list-full' }
  const missing = current.filter((id) => !seen.has(id))
  if (missing.length) return { ok: false, code: 'missing-ids', ids: missing }

  let next = lists
  /** @type {string[]} */
  const moved = []
  for (const id of ids) {
    const from = findScope(next, id)
    if (from !== null && from !== scope) {
      next = removeFromAllLists(next, id).lists
      moved.push(id)
    }
  }
  return { ok: true, lists: withList(next, scope, [...ids]), moved }
}

/**
 * Remove dangling ids (missing / not active / duplicated / over cap) and
 * return active events that are in no list. Used after loading from disk.
 * @param {TdLists} lists
 * @param {Map<string,TdEvent>} eventsById
 * @returns {{lists:TdLists, dropped:string[], unlisted:string[]}}
 */
export function repairLists(lists, eventsById) {
  const seen = new Set()
  /** @type {string[]} */
  const dropped = []
  const clean = (/** @type {unknown} */ ids) => {
    /** @type {string[]} */
    const out = []
    for (const id of Array.isArray(ids) ? ids : []) {
      if (typeof id === 'string' && !seen.has(id) && eventsById.get(id)?.status === 'active') {
        seen.add(id)
        out.push(id)
      } else dropped.push(String(id))
    }
    return out
  }
  const safe = isPlainObject(lists) ? lists : emptyLists()
  const global = clean(safe.global)
  /** @type {Record<string,TdWorkspace>} */
  const workspaces = {}
  for (const [key, ws] of Object.entries(isPlainObject(safe.workspaces) ? safe.workspaces : {})) {
    if (!isPlainObject(ws)) continue
    const entry = newWorkspaceEntry(key, {
      type: WORKSPACE_TYPES.includes(/** @type {any} */ (ws.type)) ? ws.type : 'general',
      description: typeof ws.description === 'string' ? ws.description : '',
      classified: ws.classified === true,
      setBy: ['user', 'agent', 'channel'].includes(ws.setBy) ? ws.setBy : undefined,
      recheck: ws.recheck?.base != null && ws.recheck.step != null ? ws.recheck : undefined,
    })
    entry.eventIds = clean(ws.eventIds)
    workspaces[key] = entry
  }
  /** @type {string[]} */
  const unlisted = []
  for (const ev of eventsById.values()) if (ev.status === 'active' && !seen.has(ev.id)) unlisted.push(ev.id)
  return { lists: { global, workspaces }, dropped, unlisted }
}

/**
 * Merge the DSH workspace list into our entries. New workspaces start as
 * unclassified 'general' ('excluded' and classified when internal). Entries
 * for workspaces that disappeared are removed; their event ids are returned
 * as `removedEventIds` so the caller turns them into 'workspace-removed'
 * tombstones (they are not moved to the global list).
 * @param {TdLists} lists
 * @param {{id:string, sessionCount?:number}[]} dshWorkspaces
 * @param {{internalIds?:Iterable<string>}} [opts]
 * @returns {{lists:TdLists, changed:boolean, added:string[], removed:string[], removedEventIds:string[]}}
 */
export function syncWorkspaces(lists, dshWorkspaces, { internalIds = [] } = {}) {
  const internal = new Set(internalIds)
  const present = new Set(dshWorkspaces.map((w) => w.id))
  /** @type {Record<string,TdWorkspace>} */
  const workspaces = {}
  /** @type {string[]} */
  const added = []
  /** @type {string[]} */
  const removed = []
  /** @type {string[]} */
  const removedEventIds = []
  let changed = false
  for (const { id, sessionCount } of dshWorkspaces) {
    const existing = Object.hasOwn(lists.workspaces, id) ? lists.workspaces[id] : undefined
    if (existing) {
      if (internal.has(id) && (existing.type !== 'excluded' || !existing.classified)) {
        workspaces[id] = { ...existing, type: 'excluded', classified: true }
        changed = true
      } else workspaces[id] = existing
    } else {
      workspaces[id] = internal.has(id) ? newWorkspaceEntry(id, { type: 'excluded', classified: true }) : newWorkspaceEntry(id)
      added.push(id)
      changed = true
    }
    const ws = workspaces[id]
    if (internal.has(id) || ws.setBy === 'user') {
      if (ws.recheck) {
        workspaces[id] = { ...ws }
        delete workspaces[id].recheck
        changed = true
      }
    } else if (sessionCount !== undefined && !ws.recheck) {
      workspaces[id] = { ...ws, recheck: { base: sessionCount, step: 2 } }
      changed = true
    }
  }
  for (const [id, ws] of Object.entries(lists.workspaces)) {
    if (present.has(id)) continue
    removed.push(id)
    removedEventIds.push(...ws.eventIds)
    changed = true
  }
  return { lists: changed ? { global: lists.global, workspaces } : lists, changed, added, removed, removedEventIds }
}

/**
 * Update a workspace's type / description; marks it classified.
 * @param {TdLists} lists
 * @param {string} id
 * @param {unknown} patch {type?, description?}
 * @param {{internal?:boolean, setBy?:TdWorkspace['setBy'], sessionCount?:number}} [opts]
 * @returns {{ok:true, lists:TdLists, workspace:TdWorkspace} | {ok:false, code:'unknown-workspace'|'invalid-input'|'internal-workspace'|'manual-workspace', message:string}}
 */
export function updateWorkspace(lists, id, patch, opts = {}) {
  const ws = Object.hasOwn(lists.workspaces, id) ? lists.workspaces[id] : undefined
  if (!ws) return { ok: false, code: 'unknown-workspace', message: `Unknown workspace ${id}` }
  if (opts.internal) return { ok: false, code: 'internal-workspace', message: "The plugin's own workspace is always excluded and read-only" }
  if (!isPlainObject(patch)) return { ok: false, code: 'invalid-input', message: 'Body must be an object' }
  for (const key of Object.keys(patch)) {
    if (key !== 'type' && key !== 'description') return { ok: false, code: 'invalid-input', message: `Unknown field ${key}` }
  }
  const next = { ...ws }
  if (patch.type !== undefined) {
    if (!WORKSPACE_TYPES.includes(/** @type {any} */ (patch.type))) {
      return { ok: false, code: 'invalid-input', message: `type must be one of ${WORKSPACE_TYPES.join(', ')}` }
    }
    if (ws.setBy === 'user' && opts.setBy !== 'user' && patch.type !== ws.type) {
      return { ok: false, code: 'manual-workspace', message: 'The user set this workspace manually. Only the user can change its type in Settings.' }
    }
    next.type = /** @type {WorkspaceType} */ (patch.type)
  }
  if (patch.description !== undefined) {
    if (typeof patch.description !== 'string' || patch.description.length > MAX_DESCRIPTION_LENGTH) {
      return { ok: false, code: 'invalid-input', message: `description must be a string of at most ${MAX_DESCRIPTION_LENGTH} chars` }
    }
    next.description = patch.description
  }
  next.classified = true
  if (ws.setBy !== 'user' && opts.setBy) next.setBy = opts.setBy
  if (next.setBy === 'user') delete next.recheck
  else if (opts.sessionCount !== undefined && (next.type !== ws.type || next.description !== ws.description || !ws.classified && opts.setBy === 'agent')) {
    next.recheck = { base: opts.sessionCount, step: 2 }
  }
  return { ok: true, lists: { ...lists, workspaces: { ...lists.workspaces, [id]: next } }, workspace: next }
}

/**
 * Display rule (REVISION-3 section 9, replacing CONTRACT section 3): the
 * queue belongs to the plugin, not to a main conversation. Items are shown
 * unless the master switch is off or the storage failed.
 *
 * Order (CONTRACT §19): this workspace's own list (dedicated and classified
 * only), then pushed items — active events with pushGlobal from every
 * workspace list, workspaces in the order of lists.workspaces and each list in
 * its own order (this workspace's pushed items included, so they appear even
 * when its list is not shown) — then the global list; nothing twice, at most
 * maxItems. A session in an excluded workspace shows nothing.
 * @param {object} input
 * @param {PluginState} input.pluginState
 * @param {boolean} [input.storeFailed]
 * @param {string|null} input.workspaceId workspace of the session (null: none / no session)
 * @param {TdLists} input.lists
 * @param {Map<string,TdEvent>} input.eventsById
 * @param {number} input.maxItems
 * @returns {TdEvent[]}
 */
export function selectDisplayEvents({ pluginState, storeFailed = false, workspaceId, lists, eventsById, maxItems }) {
  if (!showsItems(pluginState, storeFailed)) return []
  const ws = workspaceId !== null && Object.hasOwn(lists.workspaces, workspaceId) ? lists.workspaces[workspaceId] : null
  if (ws && ws.type === 'excluded') return []
  /** @type {TdEvent[]} */
  const out = []
  const seen = new Set()
  const take = (/** @type {string[]} */ ids) => {
    for (const id of ids) {
      if (out.length >= maxItems) return
      if (seen.has(id)) continue
      const ev = eventsById.get(id)
      if (!ev || ev.status !== 'active') continue
      seen.add(id)
      out.push(ev)
    }
  }
  // Unclassified workspaces count as general (PLAN section 4).
  if (ws && ws.type === 'dedicated' && ws.classified) take(ws.eventIds)
  for (const list of Object.values(lists.workspaces)) take(list.eventIds.filter((id) => eventsById.get(id)?.pushGlobal === true))
  take(lists.global)
  return out
}

/**
 * Map an event to the GET /items shape.
 * @param {TdEvent} ev
 * @param {TdChannel|undefined|null} channel
 * @returns {ItemView}
 */
export function toItemView(ev, channel) {
  return {
    id: ev.id,
    title: ev.title,
    // Each falls back to the other here, for display and use only; the event keeps its nulls.
    prompt: /** @type {string} */ (ev.prompt ?? ev.detail),
    detail: /** @type {string} */ (ev.detail ?? ev.prompt),
    kind: ev.kind === 'discovery' ? 'discovery' : 'reminder',
    icon: ev.icon || channel?.icon || DEFAULT_ITEM_ICON,
    channelName: channel?.name ?? '',
    channelIcon: channel?.icon ?? null,
    // Revision 4: no separate link; links are inline in the title ([text](https://…)).
    verifiedAt: ev.verifiedAt,
  }
}

/**
 * Whether items are shown: master switch on and storage readable (missing main
 * conversation or models do not hide the queue).
 * @param {PluginState} pluginState
 * @param {boolean} [storeFailed]
 */
export function showsItems(pluginState, storeFailed = false) {
  return pluginState !== 'disabled' && !storeFailed
}
