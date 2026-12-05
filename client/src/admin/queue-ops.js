// Queue reordering for PUT /queue. Pure: covered by node:test.
// The Host moves an id from its old list when it appears in another list's eventIds
// (host/core/lists.js setList), so one PUT to the target performs a move.

/**
 * Move one id inside a list.
 * @param {string[]} ids
 * @param {number} from
 * @param {number} to - clamped into range.
 * @returns {string[]} a new array (the same array when nothing moves)
 */
export function moveWithin(ids, from, to) {
  if (from < 0 || from >= ids.length) return ids
  const target = Math.max(0, Math.min(ids.length - 1, to))
  if (target === from) return ids
  const next = ids.slice()
  const [id] = next.splice(from, 1)
  next.splice(target, 0, id)
  return next
}

/**
 * eventIds for the target list after moving `id` there (appended at the end).
 * @param {string[]} targetIds
 * @param {string} id
 * @param {number} listCap
 * @returns {{ok:true, eventIds:string[]} | {ok:false, code:'list-full'|'same-list'}}
 */
export function moveAcross(targetIds, id, listCap) {
  if (targetIds.includes(id)) return { ok: false, code: 'same-list' }
  if (targetIds.length >= listCap) return { ok: false, code: 'list-full' }
  return { ok: true, eventIds: [...targetIds, id] }
}

/**
 * Lists to show: global first, then workspaces in the order given (titles resolved by caller),
 * including workspaces with empty lists so items can be moved there. Excluded and internal
 * workspaces are left out: they never show suggestions.
 * @param {{global: object[], workspaces: Record<string, object[]>}} queue
 * @param {{id:string, title:string, type:string, internal:boolean}[]} workspaces
 */
export function queueScopes(queue, workspaces) {
  const scopes = [{ scope: 'global', title: null, events: queue?.global ?? [] }]
  const known = new Set()
  for (const ws of workspaces ?? []) {
    known.add(ws.id)
    if (ws.internal || ws.type === 'excluded') continue
    scopes.push({ scope: ws.id, title: ws.title, events: queue?.workspaces?.[ws.id] ?? [] })
  }
  // Lists for workspaces the workspace endpoint did not return still need to be visible.
  for (const [id, events] of Object.entries(queue?.workspaces ?? {})) {
    if (!known.has(id) && events.length > 0) scopes.push({ scope: id, title: id, events })
  }
  return scopes
}
