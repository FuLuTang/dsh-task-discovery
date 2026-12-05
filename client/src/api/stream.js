// Change notifications from the Host: one SSE connection per browser profile.
//
// Several tabs of the GUI would each hold an EventSource, and HTTP/1.1 allows only six
// connections per origin. When Web Locks and BroadcastChannel exist, the tab holding the
// lock is the leader: it owns the EventSource (or the polling fallback) and relays every
// rev to the other tabs. When the leader closes, the lock passes to a waiting tab.
// Without those APIs each tab runs its own connection.

import {
  POLL_INTERVAL_MS, STREAM_FAILURES_BEFORE_POLL, STREAM_LOCK, STREAM_RETRY_MAX_MS, STREAM_RETRY_MIN_MS, TAB_CHANNEL,
} from '../constants.js'
import { apiUrl } from './http.js'
import { backoffDelay } from './feed-state.js'

/**
 * @param {object} options
 * @param {(rev:number) => void} options.onRev - a rev announced by the Host (possibly unchanged).
 * @param {(message:object) => void} options.onPeerMessage - non-rev messages from other tabs.
 * @param {() => Promise<number|null>} options.pollRev - one cheap read of the current rev.
 * @param {() => void} [options.onResume] - the page became visible again.
 * @returns {{post(message:object): void, dispose(): void}}
 */
export function createRevStream({ onRev, onPeerMessage, pollRev, onResume }) {
  const controller = new AbortController()
  const { signal } = controller
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(TAB_CHANNEL) : null

  const announce = (rev) => {
    onRev(rev)
    try { channel?.postMessage({ type: 'rev', rev }) } catch { /* channel closed during teardown */ }
  }

  if (channel) {
    channel.onmessage = (event) => {
      const message = event.data
      if (!message || typeof message !== 'object') return
      if (message.type === 'rev' && Number.isFinite(message.rev)) onRev(message.rev)
      else onPeerMessage(message)
    }
  }

  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
  if (channel && locks && typeof locks.request === 'function') {
    // The callback holds the lock until the returned promise settles, i.e. until dispose.
    locks.request(STREAM_LOCK, { signal }, () => runLeader(signal, announce, pollRev))
      .catch(() => { /* AbortError on dispose before acquiring */ })
  } else {
    void runLeader(signal, announce, pollRev)
  }

  const onVisibility = () => {
    if (document.visibilityState === 'visible') onResume?.()
  }
  document.addEventListener('visibilitychange', onVisibility)

  return {
    post(message) {
      try { channel?.postMessage(message) } catch { /* ignore */ }
    },
    dispose() {
      controller.abort()
      document.removeEventListener('visibilitychange', onVisibility)
      if (channel) {
        channel.onmessage = null
        channel.close()
      }
    },
  }
}

/**
 * Own the Host connection until `signal` aborts. Resolves only then.
 */
function runLeader(signal, announce, pollRev) {
  return new Promise((resolve) => {
    let source = null
    let failures = 0
    let retryTimer = null
    let pollTimer = null

    const poll = async () => {
      try {
        const rev = await pollRev()
        if (!signal.aborted && rev !== null) announce(rev)
      } catch { /* next tick retries */ }
    }
    const startPolling = () => {
      if (pollTimer !== null || signal.aborted) return
      void poll()
      pollTimer = setInterval(() => { void poll() }, POLL_INTERVAL_MS)
    }
    const stopPolling = () => {
      if (pollTimer !== null) clearInterval(pollTimer)
      pollTimer = null
    }

    const connect = () => {
      retryTimer = null
      if (signal.aborted) return
      if (typeof EventSource !== 'function') {
        startPolling()
        return
      }
      let opened = false
      try {
        // Same-origin EventSource sends cookies; withCredentials only matters cross-origin.
        source = new EventSource(apiUrl('stream'))
      } catch {
        failures += 1
        startPolling()
        scheduleRetry()
        return
      }
      source.addEventListener('open', () => {
        opened = true
        failures = 0
        stopPolling()
      })
      source.addEventListener('changed', (event) => {
        try {
          const data = JSON.parse(event.data)
          if (Number.isFinite(data?.rev)) announce(data.rev)
        } catch { /* malformed frame */ }
      })
      source.addEventListener('error', () => {
        if (signal.aborted) return
        if (!opened || source.readyState === EventSource.CLOSED) failures += 1
        if (failures >= STREAM_FAILURES_BEFORE_POLL) startPolling()
        // CLOSED means the browser gave up (HTTP error, wrong content type): reconnect ourselves.
        // CONNECTING means the browser retries on its own; leave it.
        if (source.readyState === EventSource.CLOSED) {
          source.close()
          source = null
          scheduleRetry()
        }
      })
    }

    const scheduleRetry = () => {
      if (retryTimer !== null || signal.aborted) return
      retryTimer = setTimeout(connect, backoffDelay(Math.max(1, failures), STREAM_RETRY_MIN_MS, STREAM_RETRY_MAX_MS))
    }

    signal.addEventListener('abort', () => {
      if (retryTimer !== null) clearTimeout(retryTimer)
      stopPolling()
      source?.close()
      source = null
      resolve()
    }, { once: true })

    connect()
  })
}
