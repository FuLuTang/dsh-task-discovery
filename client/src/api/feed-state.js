// Pure helpers for the shared items cache. No DOM, no React: covered by node:test.

import { MAX_VISIBLE } from '../constants.js'

// /items bodies (CONTRACT §4: {state, problems, rev, max, items}) come from this plugin's own
// Host (host/routes.js, host/core/lists.js toItemView) and are used as they are.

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
  const cap = Math.min(MAX_VISIBLE, data.max)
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
