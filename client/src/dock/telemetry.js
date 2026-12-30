import { apiRequest } from '../api/http.js'
import { submissionIds } from './visibility.js'

// Bit-parallel longest common subsequence over Unicode code points. Each set bit
// marks a column where the LCS grows. Never construct or persist edit hunks.
export function editCounts(original, actual) {
  if (typeof original !== 'string' || typeof actual !== 'string') return {}
  if (original === actual) return { sent_chars_added: 0, sent_chars_removed: 0 }
  const masks = new Map()
  let length = 0, added = 0, row = 0n
  for (const c of original) masks.set(c, (masks.get(c) ?? 0n) | (1n << BigInt(length++)))
  for (const c of actual) {
    added++
    if (!masks.has(c)) continue
    const matches = row | masks.get(c)
    row = matches & ~(matches - ((row << 1n) | 1n))
  }
  const common = row.toString(2).replace(/0/g, '').length
  return { sent_chars_added: added - common, sent_chars_removed: length - common }
}

const foreground = node => node?.isConnected && !node.closest('[inert]') && !node.ownerDocument.hidden && node.ownerDocument.hasFocus()

// Measure continuous exposure, never the hidden copies used for chip layout.
export function watchSeen(node, notify) {
  if (!node || !notify || typeof IntersectionObserver !== 'function') return
  const doc = node.ownerDocument
  const win = doc.defaultView
  let visible = false, stopped = false, timer = null
  const reset = () => { clearTimeout(timer); timer = null }
  const check = () => {
    if (stopped || !visible || !foreground(node)) return reset()
    if (timer === null) timer = setTimeout(() => {
      timer = null
      if (stopped || !visible || !foreground(node)) return
      notify()
      // Re-arm even if this same node stays on screen overnight. Local midnight
      // can be 23 or 25 hours away on a daylight-saving transition.
      const midnight = new Date().setHours(24, 0, 0, 0)
      timer = setTimeout(() => { timer = null; check() }, midnight - Date.now())
    }, 1000)
  }
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      visible = entry.intersectionRatio >= 0.5 && entry.boundingClientRect.width > 0 && entry.boundingClientRect.height > 0
      check()
    }
  }, { threshold: 0.5 })
  function stop() {
    stopped = true
    reset()
    observer.disconnect()
    doc.removeEventListener('visibilitychange', check)
    win.removeEventListener('blur', reset)
    win.removeEventListener('focus', check)
  }
  doc.addEventListener('visibilitychange', check)
  win.addEventListener('blur', reset)
  win.addEventListener('focus', check)
  observer.observe(node)
  return stop
}

export function delayBucket(ms) {
  return ms < 30_000 ? 'lt_30s' : ms < 120_000 ? '30s_2m' : ms < 300_000 ? '2_5m' : 'gte_5m'
}

// Observe the portal, not the trigger. Accumulate foreground intervals across openings.
function watchDetail(node, anchor, state, report) {
  if (!node || !anchor || typeof IntersectionObserver !== 'function') return
  const doc = node.ownerDocument, win = doc.defaultView
  let visible = false, start = null, timer, stopped = false
  const pause = () => {
    clearTimeout(timer)
    if (start !== null) state.ms += Math.max(0, Date.now() - start)
    start = null
  }
  const check = () => {
    pause()
    if (stopped || !visible || !foreground(node) || !foreground(anchor)) return
    start = Date.now()
    const threshold = [1000, 3000, 10000].find(n => state.ms < n)
    const bucket = threshold === 1000 ? 'lt_1s' : threshold === 3000 ? '1_3s' : threshold === 10000 ? '3_10s' : 'gte_10s'
    if (bucket !== state.bucket) { state.bucket = bucket; report(bucket) }
    if (threshold) timer = setTimeout(check, threshold - state.ms)
  }
  const observer = new IntersectionObserver(entries => {
    visible = entries.at(-1).intersectionRatio > 0
    check()
  })
  doc.addEventListener('visibilitychange', check)
  win.addEventListener('blur', pause)
  win.addEventListener('focus', check)
  observer.observe(node)
  return () => {
    stopped = true
    pause()
    observer.disconnect()
    doc.removeEventListener('visibilitychange', check)
    win.removeEventListener('blur', pause)
    win.removeEventListener('focus', check)
  }
}

export function createObservations(sessionFor) {
  const watches = new Map(), recorded = new Set()
  const details = new Map(), active = new Set()
  let enabled = false, generation = 0, recordedDay, disposed = false
  const exposures = new Set()
  // The Host defaults to unsent. No timers, storage or unload request needed.
  function reset() {
    generation++
    for (const unsubscribe of watches.values()) unsubscribe()
    watches.clear()
    globalThis.window?.removeEventListener('pagehide', reset)
  }
  const post = (id, body) => {
    // Local recommendation feedback works independently of external telemetry.
    if (!disposed) void apiRequest('POST', `items/${encodeURIComponent(id)}/observe`, { body }).catch(() => {})
  }
  function track(stop, group = active) {
    if (!stop) return
    group.add(stop)
    return () => { if (group.delete(stop)) stop() }
  }
  return {
    setLevel(level) {
      enabled = level === 2 || level === 3
      if (enabled) return
      for (const stop of active) stop()
      active.clear()
      details.clear()
    },
    dispose() {
      disposed = true
      this.setLevel(1)
      reset()
      for (const stop of exposures) stop()
      exposures.clear()
      recorded.clear()
    },
    linkClick(id) { post(id, { action: 'link_click' }) },
    watch(node, id) {
      if (disposed) return
      return track(watchSeen(node, () => {
        const today = new Date().toDateString()
        if (today !== recordedDay) { recordedDay = today; recorded.clear() }
        if (recorded.has(id)) return
        recorded.add(id)
        post(id, { action: 'seen' })
      }), exposures)
    },
    detail(node, anchor, id) {
      if (!enabled) return
      if (!details.has(id)) details.set(id, { ms: 0 })
      return track(watchDetail(node, anchor, details.get(id), detail_time => post(id, { action: 'detail', detail_time })))
    },
    replaced(sessionId) { watches.get(sessionId)?.(); watches.delete(sessionId) },
    // Only successful prefill starts a watch. Next local send wins, regardless of edits.
    clicked(id, original) {
      if (disposed) return
      const start = Date.now(), startGeneration = generation
      return sessionId => {
        if (disposed || generation !== startGeneration) return
        watches.get(sessionId)?.()
        watches.delete(sessionId)
        try {
          const session = sessionFor(sessionId)
          if (!session) return
          const baseline = new Set(submissionIds(session.getSnapshot()).split('\n'))
          const unsubscribe = session.subscribe(() => {
            if (generation !== startGeneration) return
            const next = session.getSnapshot()?.pendingSubmissions?.find(s => s?.requestId && !baseline.has(s.requestId))
            if (!next || watches.get(sessionId) !== unsubscribe) return
            // End only this draft's watch. The Host accepts a send before its click arrives.
            watches.delete(sessionId)
            unsubscribe()
            let counts
            try { counts = editCounts(original, next.text) } catch { /* unknown */ }
            post(id, { action: 'sent', sent: true, sent_delay: delayBucket(Date.now() - start), ...counts })
          })
          watches.set(sessionId, unsubscribe)
          globalThis.window?.addEventListener('pagehide', reset)
        } catch { /* Missing session bindings must never break prefill. */ }
      }
    },
  }
}

export function observedFeed(feed, observations) {
  if (!observations) return feed
  return { ...feed, items: feed.items.map(item => item.sample || item.projectStar || item.offerId ? item : { ...item, observations }) }
}
