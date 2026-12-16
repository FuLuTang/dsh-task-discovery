// "Preview layout": a browser-local switch that renders three built-in sample suggestions above
// the composer, so the layout can be checked with no real suggestions or before setup.
// Pure front-end: nothing is requested from or written to the Host.

export const PREVIEW_STORAGE_KEY = 'dsh-task-discovery:preview-layout'

/** How many samples show at once; the rest wait in the reserve. */
export const PREVIEW_VISIBLE = 3

/**
 * The sample pool, in showing order (ItemsResponse item shape; texts from the dictionary).
 * Covers: two inline web links + emoji icon, a long (truncated) title with a long prompt
 * (card fade / scroll), Lucide icons, no icon (fallback), a one-line prompt, and a
 * dsh://session conversation link to `sessionLinkId` (left out when there is none to point at),
 * an item pushed from another workspace (CONTRACT §19) whose card explains it with a detail, and
 * a discovery (kind, shortTitle, actionLabel, detail).
 * Like GET /items, detail falls back to the prompt.
 * @param {(key:string, params?:object) => string} t
 * @param {number} now
 * @param {{sessionLinkId?: string|null}} [options]
 */
export function samplePool(t, now, { sessionLinkId = null } = {}) {
  const item = (n, icon, extra = {}) => ({
    id: `preview:${n}`,
    title: t(`preview.item${n}.title`),
    prompt: t(`preview.item${n}.prompt`),
    detail: t(`preview.item${n}.prompt`),
    icon,
    channelIcon: null,
    channelName: t(`preview.item${n}.channel`),
    verifiedAt: now,
    sample: true,
    scope: 'global',
    ...extra,
  })
  // One workspace sample (the first), the rest global, to compare the two looks.
  const pool = [
    item(1, '📬', { scope: 'workspace' }),
    item(2, 'git-pull-request'),
    item(3, 'calendar'),
    item(5, ''), // no icon: the default icon
    item(6, 'mail'),
  ]
  if (sessionLinkId) pool.splice(3, 0, item(4, 'message-square', { title: t('preview.item4.title', { id: sessionLinkId }) }))
  // Pushed from another workspace, with a detail of its own; its title links a conversation when there is one.
  const link = sessionLinkId ? ` [${t('preview.item7.link')}](dsh://session/${sessionLinkId})` : ''
  // A discovery (0.3): found by an investigation, with a short title for the single row, its own
  // action button and a detail in three short paragraphs.
  pool.splice(1, 0, item(8, 'search', {
    scope: 'workspace',
    kind: 'discovery',
    shortTitle: t('preview.item8.short'),
    actionLabel: t('preview.item8.action'),
    detail: t('preview.item8.detail'),
  }))
  pool.splice(2, 0, item(7, 'clock', { scope: 'other', home: { id: 'preview', name: t('preview.item7.home') }, title: `${t('preview.item7.title')}${link}`, detail: t('preview.item7.detail') }))
  return pool
}

/**
 * Rotation state for the removal demo: which pool entries show, and where the reserve cursor is.
 * Shown entries get a per-turn key (`<id>#<turn>`) so an entry coming back after a full cycle is
 * a new row (it animates in) even if its previous copy is still fading out.
 * @returns {{shown: {key:string, index:number}[], cursor:number}}
 */
export function initialRotation(poolSize, visible = PREVIEW_VISIBLE) {
  const count = Math.min(visible, poolSize)
  return { shown: Array.from({ length: count }, (_, i) => ({ key: `${i}#0`, index: i })), cursor: count }
}

/**
 * × on a shown sample: drop it and append the next reserve entry (cycling back to the start of
 * the pool when the reserve runs out), skipping entries already showing.
 */
export function rotateAfterDismiss(state, key, poolSize) {
  const shown = state.shown.filter(entry => entry.key !== key)
  if (shown.length === state.shown.length || poolSize === 0) return state
  let cursor = state.cursor
  for (let tries = 0; tries < poolSize; tries += 1) {
    const index = cursor % poolSize
    const turn = Math.floor(cursor / poolSize)
    cursor += 1
    if (shown.some(entry => entry.index === index)) continue
    shown.push({ key: `${index}#${turn}`, index })
    break
  }
  return { shown, cursor }
}

/** Items to render for a rotation state (ids made unique per turn). */
export function rotationItems(pool, state) {
  return state.shown
    .filter(entry => entry.index < pool.length)
    .map(entry => ({ ...pool[entry.index], id: `${pool[entry.index].id}#${entry.key}` }))
}

/** Parse the stored flag; anything but '1' is off. */
export const parsePreviewFlag = value => value === '1'

/**
 * Observable on/off flag backed by localStorage, synced across tabs through `storage` events.
 * @param {Storage|undefined} storage
 */
export function createPreviewSource(storage = globalThis.localStorage) {
  return createFlagSource({ key: PREVIEW_STORAGE_KEY, defaultValue: false, storage })
}

/** Browser-local "Sidebar badges" switch: on unless the user turned it off. */
export const BADGES_STORAGE_KEY = 'dsh-task-discovery:sidebar-badges'
export function createBadgesSource(storage = globalThis.localStorage) {
  return createFlagSource({ key: BADGES_STORAGE_KEY, defaultValue: true, storage })
}

/**
 * Observable boolean backed by localStorage ('1' / '0'; absent = default), synced across tabs
 * through `storage` events.
 */
export function createFlagSource({ key, defaultValue, storage = globalThis.localStorage }) {
  const read = () => {
    try {
      const raw = storage?.getItem(key)
      if (raw === null || raw === undefined) return defaultValue
      return defaultValue ? raw !== '0' : parsePreviewFlag(raw)
    } catch {
      return defaultValue
    }
  }
  let value = read()
  const listeners = new Set()
  const emit = () => { for (const listener of listeners) listener() }
  const onStorage = (event) => {
    if (event.key !== key) return
    const next = read()
    if (next !== value) { value = next; emit() }
  }
  return {
    getSnapshot: () => value,
    subscribe(listener) {
      if (listeners.size === 0 && typeof window !== 'undefined') window.addEventListener('storage', onStorage)
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0 && typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
      }
    },
    set(next) {
      value = !!next
      try {
        if (value === defaultValue) storage?.removeItem(key)
        else storage?.setItem(key, value ? '1' : '0')
      } catch { /* private mode: keep it for this page only */ }
      emit()
    },
  }
}
