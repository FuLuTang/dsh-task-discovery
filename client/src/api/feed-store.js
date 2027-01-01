// One cache of /items responses shared by every mounted dock (all sessions, all panes)
// and, through stream.js, by every tab. Components read it through per-session
// observable sources that the slot renderer turns into `useFeed(selector)`.

import { MARK_RETRY_DELAYS_MS } from '../constants.js'
import { apiRequest, ApiError } from './http.js'
import { isStale, shouldAccept, visibleItems } from './feed-state.js'
import { createRevStream } from './stream.js'
import { createObservations } from '../dock/telemetry.js'

/** Keep the stream open this long after the last dock unmounts (session switches remount). */
const STREAM_LINGER_MS = 30_000

const EMPTY_SNAPSHOT = Object.freeze({ status: 'loading', data: null, items: Object.freeze([]) })

const shownOffers = new Set()
const postOffer = (id, action) => apiRequest('POST', `gap-offer/${encodeURIComponent(id)}`, { body: { action } })

export function reportOfferShown(id) {
  if (shownOffers.has(id)) return
  shownOffers.add(id)
  void postOffer(id, 'shown').catch(() => {})
}

/**
 * @param {object} [options]
 * @param {(kind:'click'|'skip', sessionId:string|undefined) => void} [options.onMarkFailed]
 */
export function createFeedStore(options = {}) {
  const observations = createObservations(options.sessionFor)
  /** @type {Map<string, {data:object|null, status:string, inflight:Promise<void>|null, again:boolean, listeners:Set<Function>, snapshot:object}>} */
  const entries = new Map()
  const sources = new Map()
  const hidden = new Set()
  const handledOffers = new Set()
  const openingOffers = new Set()
  // Global across panes. Undefined reserves the optional slot while loading
  // or after an action, so Star doesn't flash in or replace a dismissed card.
  let offer
  let offerRequest = 0
  let knownRev = 0
  const revListeners = new Set()
  const bumpRev = (rev) => {
    if (!(rev > knownRev)) return false
    knownRev = rev
    for (const listener of revListeners) listener()
    return true
  }
  let refs = 0
  let stream = null
  let lingerTimer = null
  let disposed = false

  const entryFor = (key) => {
    let entry = entries.get(key)
    if (!entry) {
      entry = { data: null, status: 'loading', inflight: null, again: false, listeners: new Set(), snapshot: EMPTY_SNAPSHOT }
      entries.set(key, entry)
    }
    return entry
  }

  const publish = (entry) => {
    const items = visibleItems(entry.data, hidden)
    const prev = entry.snapshot
    const sameItems = prev.items.length === items.length && prev.items.every((it, i) => it === items[i])
    if (prev.status === entry.status && prev.data === entry.data && sameItems && prev.offer === offer) return
    entry.snapshot = Object.freeze({ status: entry.status, data: entry.data, offer, items: sameItems ? prev.items : Object.freeze(items) })
    for (const listener of entry.listeners) listener()
  }
  const publishAll = () => { for (const entry of entries.values()) publish(entry) }

  const refreshOffer = async () => {
    const request = ++offerRequest
    const result = await apiRequest('GET', 'gap-offer').catch(() => null)
    if (disposed || request !== offerRequest) return
    const next = result?.offer
    const valid = next && [next.id, next.title, next.detail, next.prompt].every(s => typeof s === 'string' && s.trim())
    offer = valid && !handledOffers.has(next.id) ? next : null
    publishAll()
  }

  const refresh = (key) => {
    const entry = entryFor(key)
    if (entry.inflight) {
      entry.again = true
      return entry.inflight
    }
    void refreshOffer() // Never delay real suggestions on this optional request.
    entry.inflight = (async () => {
      try {
        const data = await apiRequest('GET', 'items', { query: { sessionId: key || undefined } })
        if (disposed) return
        bumpRev(data.rev)
        if (shouldAccept(entry.data, data)) {
          if (data.rev >= knownRev) observations.setLevel(data.telemetryLevel)
          entry.data = data
          entry.status = 'ready'
        }
      } catch {
        if (disposed) return
        // Keep showing the last good data; a later rev or poll retries.
        if (entry.data === null) entry.status = 'error'
      } finally {
        entry.inflight = null
      }
      publish(entry)
      if (entry.again && !disposed) {
        entry.again = false
        void refresh(key)
      }
    })()
    return entry.inflight
  }

  const refreshWatched = (onlyStale) => {
    for (const [key, entry] of entries) {
      if (entry.listeners.size === 0) continue
      if (!onlyStale || isStale(entry.data, knownRev)) void refresh(key)
    }
  }

  const onRev = (rev) => {
    bumpRev(rev)
    refreshWatched(true)
  }

  const setHidden = (id, on, broadcast) => {
    if (on === hidden.has(id)) return
    if (on) hidden.add(id)
    else hidden.delete(id)
    if (broadcast) stream?.post({ type: on ? 'hide' : 'unhide', id })
    publishAll()
  }

  const ensureStream = () => {
    if (lingerTimer !== null) {
      clearTimeout(lingerTimer)
      lingerTimer = null
    }
    if (stream || disposed) return
    stream = createRevStream({
      onRev,
      onPeerMessage(message) {
        if ((message.type === 'hide' || message.type === 'unhide') && typeof message.id === 'string') {
          setHidden(message.id, message.type === 'hide', false)
        }
      },
      async pollRev() {
        return (await apiRequest('GET', 'items')).rev
      },
      onResume() { refreshWatched(false) },
    })
  }

  const releaseStream = () => {
    if (refs > 0 || !stream || lingerTimer !== null) return
    lingerTimer = setTimeout(() => {
      lingerTimer = null
      if (refs === 0 && stream) {
        stream.dispose()
        stream = null
      }
    }, STREAM_LINGER_MS)
  }

  /**
   * Observable source for one session (stable identity per key, as the renderer caches by identity).
   * @param {string|undefined} sessionId
   */
  const sourceFor = (sessionId) => {
    const key = sessionId ?? ''
    let source = sources.get(key)
    if (source) return source
    source = {
      getSnapshot: () => entryFor(key).snapshot,
      subscribe(listener) {
        const entry = entryFor(key)
        entry.listeners.add(listener)
        refs += 1
        ensureStream()
        if (entry.data === null || isStale(entry.data, knownRev)) void refresh(key)
        return () => {
          entry.listeners.delete(listener)
          refs -= 1
          releaseStream()
        }
      },
    }
    sources.set(key, source)
    return source
  }

  /**
   * Observable newest rev, for surfaces (the management page) that refetch on change.
   * Subscribing keeps the shared stream open like a mounted dock does.
   */
  const revSource = {
    getSnapshot: () => knownRev,
    subscribe(listener) {
      revListeners.add(listener)
      refs += 1
      ensureStream()
      return () => {
        revListeners.delete(listener)
        refs -= 1
        releaseStream()
      }
    },
  }

  /** POST a mark with bounded retries. */
  const mark = async (kind, id, sessionId, reason, page = null) => {
    for (let attempt = 0; ; attempt += 1) {
      try {
        // Idempotent on the Host (CONTRACT §4): a tombstone also answers 200.
        await apiRequest('POST', `items/${encodeURIComponent(id)}/${kind}`, { query: { sessionId }, body: reason ? { reason } : page ? { page } : undefined })
        return true
      } catch (error) {
        if (disposed) return true
        // An unknown id cannot come back either: treat it as done.
        if (error instanceof ApiError && error.status === 404) return true
        // Other 4xx (auth, validation) will not heal by retrying.
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false
        const delay = MARK_RETRY_DELAYS_MS[attempt]
        if (delay === undefined) return false
        await new Promise(r => setTimeout(r, delay))
      }
    }
  }

  function sourcePage(sessionId) {
    try {
      const snap = options.sessionFor?.(sessionId)?.getSnapshot()
      if (snap?.openState === 'open' && typeof snap.blank === 'boolean') return snap.blank ? 'new' : 'existing'
    } catch { /* Missing bindings must not block a prefill. */ }
    return null
  }
  const markClicked = async (id, sessionId, page = sourcePage(sessionId)) => {
    setHidden(id, true, true)
    const ok = await mark('click', id, sessionId, undefined, page)
    if (!ok) options.onMarkFailed?.('click', sessionId)
    else void refreshWatched(false)
  }

  return {
    observations,
    sourceFor,
    revSource,
    async finishOffer(id, action, openDraft) {
      if (!offer || offer.id !== id || handledOffers.has(id)) return
      if (action === 'open') {
        if (openingOffers.has(id)) return
        openingOffers.add(id)
        try {
          if (!(await openDraft(offer.prompt))) return
        } catch { return } finally { openingOffers.delete(id) }
        // A dismissal while switching sessions wins. Never clear a newer offer.
        if (handledOffers.has(id)) return
      }
      handledOffers.add(id)
      if (offer?.id === id) {
        offerRequest++
        offer = undefined
        publishAll()
      }
      await postOffer(id, action).catch(() => {})
    },
    /** Re-read every watched session now (e.g. after the management page changed what they show). */
    refreshAll: () => refreshWatched(false),

    /** Optimistically hide, then tell the Host. A failed report stays hidden: the prompt is already in use. */
    markClicked,

    /**
     * Click whose prompt may not land (a conversation to create or open): hide the entry at once so it
     * cannot be clicked twice, run `work`, and only when it reports success tell the Host (which turns
     * the click into a tombstone). Failure (false or a throw) shows the entry again, nothing reported.
     * @param {() => Promise<boolean>} work - resolves true when the prompt is in a composer.
     * @returns {Promise<boolean>}
     */
    async clickAfter(id, sessionId, work) {
      // Capture the source before navigation, not the destination of the draft.
      const page = sourcePage(sessionId)
      setHidden(id, true, true)
      let landed = false
      try { landed = (await work()) === true } catch { /* treated as a failure */ }
      if (!landed) {
        setHidden(id, false, true)
        return false
      }
      await markClicked(id, sessionId, page)
      return true
    },

    /**
     * Optimistically hide; restore the entry if the Host never accepts the skip.
     * @param {'skip'|'not-interested'} [reason] - × is 'skip' ("skip for now"); the detail card's
     *   button is 'not-interested'.
     */
    async markSkipped(id, sessionId, reason = 'skip') {
      setHidden(id, true, true)
      const ok = await mark('skip', id, sessionId, reason)
      if (!ok) {
        setHidden(id, false, true)
        options.onMarkFailed?.('skip', sessionId)
      } else {
        void refreshWatched(false)
      }
      return ok
    },

    dispose() {
      observations.dispose()
      disposed = true
      if (lingerTimer !== null) clearTimeout(lingerTimer)
      stream?.dispose()
      stream = null
      for (const entry of entries.values()) entry.listeners.clear()
      revListeners.clear()
    },
  }
}
