// Pure helpers for the shared items cache. No DOM, no React: covered by node:test.

import { MAX_VISIBLE } from '../constants.js'

const STATES = new Set(['ok', 'unconfigured', 'error', 'disabled'])

/**
 * Coerce an untrusted /items body into the ItemsResponse shape (CONTRACT §4).
 * Malformed items are dropped instead of crashing the slot.
 * @param {unknown} raw
 * @returns {{state:string, problems:{code:string,message:string}[], rev:number, max:number, items:object[]}}
 */
export function normalizeItemsResponse(raw) {
  const body = raw && typeof raw === 'object' ? raw : {}
  const state = STATES.has(body.state) ? body.state : 'error'
  const problems = Array.isArray(body.problems)
    ? body.problems
      .filter(p => p && typeof p === 'object' && typeof p.code === 'string')
      .map(p => ({ code: p.code, message: typeof p.message === 'string' ? p.message : '' }))
    : []
  const items = Array.isArray(body.items)
    ? body.items
      .filter(it => it && typeof it === 'object' && typeof it.id === 'string' && typeof it.title === 'string')
      .map(it => ({
        id: it.id,
        title: it.title,
        prompt: typeof it.prompt === 'string' ? it.prompt : it.title,
        icon: typeof it.icon === 'string' ? it.icon : '',
        // Not in CONTRACT today; used as the icon fallback if the Host ever sends it.
        channelIcon: typeof it.channelIcon === 'string' ? it.channelIcon : null,
        channelName: typeof it.channelName === 'string' ? it.channelName : '',
        verifiedAt: Number.isFinite(it.verifiedAt) ? it.verifiedAt : null,
        // Which list it came from (host 6d5313a): this workspace's own list or the global one.
        scope: it.scope === 'workspace' || it.scope === 'global' ? it.scope : null,
      }))
    : []
  return {
    state,
    problems,
    rev: Number.isFinite(body.rev) ? body.rev : 0,
    max: Number.isFinite(body.max) && body.max > 0 ? Math.floor(body.max) : MAX_VISIBLE,
    items,
  }
}

/**
 * Whether a freshly fetched response should replace the cached one.
 * Responses can arrive out of order; an older rev never overwrites a newer one.
 */
export function shouldAccept(cached, incoming) {
  if (!cached) return true
  return incoming.rev >= cached.rev
}

/**
 * Whether a cached entry is stale relative to the newest rev the stream announced.
 * @param {{rev:number}|null} cached
 * @param {number} knownRev
 */
export function isStale(cached, knownRev) {
  if (!cached) return true
  return knownRev > cached.rev
}

/**
 * Items the dock may show (any state but 'disabled'): drops ids hidden locally (clicked or dismissed but not yet
 * reflected by the Host) and caps the count.
 * @param {{items:object[], max:number}|null} data
 * @param {ReadonlySet<string>} hidden
 */
export function visibleItems(data, hidden) {
  // Items show in any state the Host returns them for (REVISION-3 §9), except a disabled plugin.
  if (!data || data.state === 'disabled') return []
  const cap = Math.min(MAX_VISIBLE, data.max || MAX_VISIBLE)
  const out = []
  for (const item of data.items) {
    if (hidden.has(item.id)) continue
    out.push(item)
    if (out.length >= cap) break
  }
  return out
}

/**
 * Next delay for stream reconnects: exponential, capped.
 * @param {number} failures - consecutive failures so far (>= 1).
 */
export function backoffDelay(failures, min, max) {
  const exp = Math.min(failures - 1, 16)
  return Math.min(max, min * 2 ** exp)
}
