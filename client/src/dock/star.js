// This entry exists only in the dock, never in the feed store or its feedback queue.
export const STAR_DELAY_MS = 3 * 24 * 60 * 60 * 1000
const KEY = 'dsh-task-discovery:star'
const PROJECT = 'https://github.com/FuLuTang/dsh-task-discovery'

export function starDue(firstSeen, now) {
  return Number.isSafeInteger(firstSeen) && firstSeen >= 0 && now - firstSeen >= STAR_DELAY_MS
}

export function withDockExtra(feed, due, t) {
  const { items, data, offer } = feed
  // An empty response can also mean an excluded workspace. Never appear alone.
  if (offer === undefined || (!offer && !due) || feed.status !== 'ready' || data?.state !== 'ok' || !items.length || !(items.length < data.max)) return feed
  const extra = offer ? {
    id: `gap:${offer.id}`, offerId: offer.id, scope: 'global', icon: 'link',
    title: offer.title, detail: offer.detail,
  } : {
    id: 'local:project-star', projectStar: true, scope: 'global', icon: 'brand:github',
    title: t('dock.star.title'), detail: t('dock.star.detail'), channelName: 'GitHub',
  }
  return { ...feed, items: [...items, extra] }
}

// One timestamp per browser, replaced by a terminal marker on any action.
export function createStarSource(browser = globalThis, now = Date.now) {
  const listeners = new Set()
  let due = false
  let done = false
  let timer
  const update = value => {
    if (due === value) return
    due = value
    for (const listener of listeners) listener()
  }
  function refresh() {
    clearTimeout(timer)
    if (done) return
    try {
      const store = browser.localStorage
      const raw = store.getItem(KEY)
      const time = now()
      const firstSeen = raw === null ? time : Number(raw)
      if (raw === null) store.setItem(KEY, String(time))
      if (starDue(firstSeen, time)) {
        // A readable timestamp doesn't guarantee we can persist a dismissal.
        // Probe separately so we never overwrite another tab's 'done' marker.
        const probe = `${KEY}:probe`
        store.setItem(probe, '1')
        const writable = store.getItem(probe) === '1'
        store.removeItem(probe)
        return update(writable)
      }
      if (listeners.size && Number.isSafeInteger(firstSeen) && firstSeen >= 0 && firstSeen <= time) {
        timer = setTimeout(refresh, firstSeen + STAR_DELAY_MS - time)
      }
    } catch { /* Storage denied: no reminder. */ }
    update(false)
  }
  const onStorage = event => { if (event.key === KEY || event.key === null) refresh() }
  refresh()
  return {
    getSnapshot: () => due,
    subscribe(listener) {
      listeners.add(listener)
      if (listeners.size === 1) {
        browser.addEventListener('storage', onStorage)
        refresh()
      }
      return () => {
        listeners.delete(listener)
        if (!listeners.size) {
          clearTimeout(timer)
          browser.removeEventListener('storage', onStorage)
        }
      }
    },
    finish(open) {
      if (!due) return
      done = true
      try { browser.localStorage.setItem(KEY, 'done') } catch { /* Keep it dismissed for this page. */ }
      update(false)
      if (open) {
        try { browser.open(PROJECT, '_blank', 'noopener,noreferrer') } catch { /* Popup blocked. */ }
      }
    },
  }
}
