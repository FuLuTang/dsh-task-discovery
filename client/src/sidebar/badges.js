// Workspace badges in DSH's left sidebar: a notification-style count at the right end of each
// workspace row (where its hover actions appear) = active suggestions in that workspace's own list
// (GET /queue; the global list is not counted).
//
// DSH offers no slot there, so this reads DSH's DOM but NEVER writes to it: badges live in our own
// fixed layer on document.body (pointer-events:none, aria-hidden). It only adds listeners to the
// rows (pointerenter/leave, contextmenu) and removes them on dispose.
//
// DSH DOM conventions relied on (DSH 0.2.3-alpha.3; see docs/client-notes.md §4m):
//  - workspace row: [role="treeitem"][data-row-key="workspace:<key>"]
//    (dsh-client-ui-workspace/src/client/rows/Rows.tsx:214-216);
//  - <key> is the workspaceId; the ungrouped bucket's key is '' (tree.ts:20, 367-369, 377-384);
//  - the folder icon is the row's first child <span> (Rows.tsx:233-235);
//  - the row's menu button carries aria-haspopup="menu" + aria-expanded (ui-context-menu Button.tsx:40-41);
//  - a collapsed sidebar sets data-sidebar-collapsed on the app frame (ui-layout AppFrame.tsx:309).
// Anything missing → no badge (one console.debug), never an exception.

export const ROW_SELECTOR = '[role="treeitem"][data-row-key^="workspace:"]'
/** Re-place delays after a transition / animation / resize (ms). */
const BURST_MS = [80, 200, 400, 700]
const ID_RE = /^[A-Za-z0-9_.:-]{1,200}$/

/** workspaceId from a row's data-row-key; null for the ungrouped bucket or anything unexpected. */
export function parseWorkspaceId(rowKey) {
  if (typeof rowKey !== 'string' || !rowKey.startsWith('workspace:')) return null
  const id = rowKey.slice('workspace:'.length)
  return ID_RE.test(id) ? id : null
}

/** Badge text: null for 0 / invalid, '99+' above 99. */
export function badgeText(count) {
  if (!Number.isFinite(count) || count <= 0) return null
  return count > 99 ? '99+' : String(Math.floor(count))
}

/**
 * Counts per workspace from GET /queue ({global, workspaces: {id: activeEvents[]}}, active only)
 * and GET /status; nothing while the plugin is off.
 * @returns {Map<string, number>}
 */
export function countsFromQueue(queue, status) {
  const out = new Map()
  if (!queue || typeof queue !== 'object') return out
  if (status && (status.state === 'disabled' || status.enabled === false)) return out
  for (const [id, list] of Object.entries(queue.workspaces ?? {})) {
    const n = Array.isArray(list) ? list.filter(e => !e || e.status === undefined || e.status === 'active').length : 0
    if (n > 0) out.set(id, n)
  }
  return out
}

/**
 * Sample counts for "Preview layout", by workspace row order: one digit, a row with 0 (shows no
 * badge), two digits, 99+.
 */
export const SAMPLE_COUNTS = Object.freeze([1, 3, 0, 12, 150])

/**
 * Deterministic sample counts for the workspace ids in sidebar order (preview only; replaces
 * the real counts while preview is on).
 * @param {string[]} ids
 * @returns {Map<string, number>}
 */
export function sampleCounts(ids) {
  const out = new Map()
  ids.forEach((id, i) => out.set(id, SAMPLE_COUNTS[i % SAMPLE_COUNTS.length]))
  return out
}

/** Whether a computed background colour paints nothing. */
export function isTransparent(color) {
  if (!color || color === 'transparent') return true
  const m = /rgba?\(([^)]*)\)/.exec(color)
  if (!m) return false
  const parts = m[1].split(/[\s,/]+/).filter(Boolean)
  return parts.length === 4 && Number.parseFloat(parts[3]) === 0
}

/**
 * Badge anchor (fixed): the row's right end, where the hover buttons appear (Rows.tsx:242-258),
 * vertically centred. `left` is the badge's RIGHT edge (CSS translates it by -100% / -50%):
 * the row's content right (border-box right minus its right border and padding), never past the
 * sidebar's scrollable area (so it does not sit on a scrollbar).
 * @param {{rowRect:{top:number,bottom:number,right:number}, paddingRight?:number, borderRight?:number, clipRight?:number}} input
 * @returns {{left:number, top:number}}
 */
export function badgeAnchor({ rowRect, paddingRight = 0, borderRight = 0, clipRight = Infinity }) {
  const contentRight = rowRect.right - borderRight - paddingRight
  return {
    left: Math.round(Math.min(contentRight, clipRight - 2)),
    top: Math.round((rowRect.top + rowRect.bottom) / 2),
  }
}

/**
 * Per-row "do not cover" state: hovered rows, the row whose menu is open, the row holding focus.
 * Pure bookkeeping, driven by listeners.
 */
export function createRowState() {
  const hovered = new Set()
  let menuRow = null
  return {
    enter: id => hovered.add(id),
    leave: id => hovered.delete(id),
    openMenu: (id) => { menuRow = id },
    closeMenu: () => { menuRow = null },
    get menuRow() { return menuRow },
    /** @param {{focused:boolean, menuButtonExpanded:boolean}} live - read from the DOM at update time. */
    hidden(id, live = {}) {
      return hovered.has(id) || menuRow === id || !!live.focused || !!live.menuButtonExpanded
    },
    clear() { hovered.clear(); menuRow = null },
  }
}

/**
 * Install the badge layer. All DOM writes are to our own layer; every callback is guarded.
 * @param {{
 *   doc?: Document, win?: Window,
 *   loadCounts: () => Promise<Map<string, number>>,
 *   subscribeRev?: (fn: () => void) => () => void,
 *   preview?: {getSnapshot: () => boolean, subscribe: (fn: () => void) => () => void},
 *   pollMs?: number, scanMs?: number,
 * }} options
 *   preview: the "Preview layout" switch; while on, every workspace row shows a sample count
 *   (SAMPLE_COUNTS, by row order) instead of the real one.
 * @returns {() => void} dispose: removes the layer and every listener / observer / timer.
 */
export function installSidebarBadges({ doc = document, win = window, loadCounts, subscribeRev, preview, pollMs = 60_000, scanMs = 2000 }) {
  let disposed = false
  let failed = false
  let debugged = false
  const debugOnce = (msg, err) => {
    if (debugged) return
    debugged = true
    try { console.debug(`[dsh-task-discovery] sidebar badges: ${msg}`, err ?? '') } catch { /* ignore */ }
  }
  /** Error boundary for every callback: after one failure the feature switches itself off. */
  const guard = fn => (...args) => {
    if (disposed || failed) return undefined
    try { return fn(...args) } catch (err) {
      failed = true
      debugOnce('disabled after an error', err)
      try { layer.replaceChildren() } catch { /* ignore */ }
      return undefined
    }
  }

  const layer = doc.createElement('div')
  layer.className = 'tdb-layer'
  layer.setAttribute('aria-hidden', 'true')
  layer.setAttribute('data-plugin', 'dsh-task-discovery')
  doc.body.appendChild(layer)

  let counts = new Map()
  const rowState = createRowState()
  const badges = new Map() // workspaceId → our badge element
  const rowListeners = new Map() // row element → { id, remove }
  let tree = null
  let mutation = null
  let resize = null
  let frame = 0

  const schedule = () => {
    if (disposed || failed || frame) return
    frame = win.requestAnimationFrame(guard(() => { frame = 0; update() }))
  }

  const watchRow = (row, id) => {
    const known = rowListeners.get(row)
    if (known && known.id === id) return
    known?.remove()
    const enter = guard(() => { rowState.enter(id); schedule() })
    const leave = guard(() => { rowState.leave(id); schedule() })
    const menu = guard(() => { rowState.openMenu(id); schedule() })
    row.addEventListener('pointerenter', enter)
    row.addEventListener('pointerleave', leave)
    row.addEventListener('contextmenu', menu)
    rowListeners.set(row, {
      id,
      remove: () => {
        row.removeEventListener('pointerenter', enter)
        row.removeEventListener('pointerleave', leave)
        row.removeEventListener('contextmenu', menu)
      },
    })
  }

  // Right limit of the sidebar's scrolling area (its client box: excludes a scrollbar), found
  // once per tree. (The badge underlay uses the public --dsw-specific-sidebar-fill token.)
  let scroller = null
  const findScroller = (start) => {
    for (let el = start, depth = 0; el && el !== doc.body && depth < 8; el = el.parentElement, depth += 1) {
      const style = win.getComputedStyle?.(el)
      if (style && /(auto|scroll|overlay)/.test(style.overflowY ?? '')) return el
    }
    return null
  }

  const attachTree = (next) => {
    if (next === tree) return
    scroller = next ? findScroller(next) : null
    mutation?.disconnect()
    resize?.disconnect()
    tree = next
    if (!tree) return
    if (typeof win.MutationObserver === 'function') {
      mutation = new win.MutationObserver(guard(schedule))
      mutation.observe(tree, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-expanded'] })
    }
    if (typeof win.ResizeObserver === 'function') {
      resize = new win.ResizeObserver(guard(schedule))
      resize.observe(tree)
    }
  }

  const previewOn = () => {
    try { return !!preview?.getSnapshot() } catch { return false }
  }

  function update() {
    const rows = [...doc.querySelectorAll(ROW_SELECTOR)]
    const sample = previewOn()
    const shown = sample
      ? sampleCounts(rows.map(row => parseWorkspaceId(row.getAttribute('data-row-key'))).filter(id => id !== null))
      : counts
    if (rows.length === 0) {
      attachTree(null)
      if (shown.size > 0) debugOnce('no workspace rows found (DSH sidebar structure changed or not rendered)')
    } else {
      attachTree(rows[0].closest('[role="tree"]') ?? rows[0].parentElement)
    }
    // A menu opened with a right click is over once no menu is in the document.
    if (rowState.menuRow !== null && !doc.querySelector('[role="menu"]')) rowState.closeMenu()

    const seen = new Set()
    const live = new Set(rows)
    for (const [row, entry] of rowListeners) if (!live.has(row) || !row.isConnected) { entry.remove(); rowListeners.delete(row) }
    for (const row of rows) {
      const id = parseWorkspaceId(row.getAttribute('data-row-key'))
      if (id === null) continue
      watchRow(row, id)
      const text = badgeText(shown.get(id))
      if (text === null) continue
      const rect = row.getBoundingClientRect()
      const collapsed = !!row.closest('[data-sidebar-collapsed]')
      const active = doc.activeElement
      const hidden = collapsed
        || rowState.hidden(id, {
          focused: !!active && active !== doc.body && row.contains(active),
          menuButtonExpanded: !!row.querySelector('[aria-haspopup="menu"][aria-expanded="true"]'),
        })
        || rect.width === 0 || rect.height === 0
        || !visibleAt(row, rect)
      if (hidden) continue
      seen.add(id)
      let badge = badges.get(id)
      if (!badge) {
        badge = doc.createElement('span')
        badge.className = 'tdb-badge'
        badges.set(id, badge)
        layer.appendChild(badge)
      }
      if (badge.textContent !== text) badge.textContent = text
      badge.setAttribute('data-wide', text.length > 1 ? 'true' : 'false')
      badge.setAttribute('data-sample', sample ? 'true' : 'false')
      badge.setAttribute('data-underlay', needsUnderlay(row) ? 'true' : 'false')
      // Same colour as the workspace title as actually rendered (read-only; written to our own
      // element): follows the theme, and any sidebar-level override, exactly.
      const color = titleColor(row)
      if (color && badge.style.color !== color) {
        badge.style.color = color
        badge.style.borderColor = color
      }
      const style = win.getComputedStyle?.(row)
      const clip = scroller ? scroller.getBoundingClientRect().left + scroller.clientLeft + scroller.clientWidth : Infinity
      const pos = badgeAnchor({
        rowRect: rect,
        paddingRight: parseFloat(style?.paddingRight) || 0,
        borderRight: parseFloat(style?.borderRightWidth) || 0,
        clipRight: clip,
      })
      badge.style.left = `${pos.left}px`
      badge.style.top = `${pos.top}px`
    }
    for (const [id, badge] of badges) if (!seen.has(id)) { badge.remove(); badges.delete(id) }
  }

  /** Computed colour of the row's title text (the deepest text span), or null. */
  function titleColor(row) {
    const spans = [...row.querySelectorAll('span')].filter(el => el.children.length === 0 && el.textContent.trim())
    const title = spans[spans.length - 1] ?? row
    const color = win.getComputedStyle?.(title)?.color
    return color && !isTransparent(color) ? color : null
  }

  /**
   * Underlay only over a truncated title (the badge sits on its ellipsis), and only on a row
   * without a background of its own (a selected / highlighted row keeps its own colour).
   */
  function needsUnderlay(row) {
    const truncated = [...row.querySelectorAll('span')].some(el => el.scrollWidth > el.clientWidth + 1)
    if (!truncated) return false
    return isTransparent(win.getComputedStyle?.(row)?.backgroundColor)
  }

  /**
   * Scrolled out of the sidebar, under a drawer mask / menu / dialog: the row's right end (where
   * the badge goes) is not on top. Our layer is pointer-events:none, so it never hits itself.
   */
  function visibleAt(row, rect) {
    if (typeof doc.elementFromPoint !== 'function') return true
    const x = rect.right - Math.min(16, rect.width / 2)
    const y = rect.top + rect.height / 2
    if (x < 0 || y < 0 || x > win.innerWidth || y > win.innerHeight) return false
    const hit = doc.elementFromPoint(x, y)
    return !!hit && row.contains(hit)
  }

  const refresh = guard(async () => {
    try {
      counts = await loadCounts()
    } catch {
      counts = new Map()
    }
    if (!disposed) schedule()
  })

  const onScroll = guard(schedule)
  const onFocus = guard(schedule)
  // Transforms (the mobile drawer sliding in, a collapsing sidebar) are invisible to observers:
  // after a transition / animation ends, or a resize, re-place a few times while things settle.
  const burstTimers = new Set()
  const burst = guard(() => {
    schedule()
    if (burstTimers.size > 0) return // a burst is already running (transitions fire often)
    for (const ms of BURST_MS) {
      const id = win.setTimeout(() => { burstTimers.delete(id); schedule() }, ms)
      burstTimers.add(id)
    }
  })
  doc.addEventListener('scroll', onScroll, true)
  doc.addEventListener('focusin', onFocus)
  doc.addEventListener('focusout', onFocus)
  win.addEventListener('resize', burst)
  doc.addEventListener('transitionend', burst, true)
  doc.addEventListener('animationend', burst, true)
  doc.addEventListener('transitionrun', burst, true)
  // Slow fallback while there is something to show (2s; the bursts handle motion).
  const scanTimer = win.setInterval(guard(() => { if ((counts.size > 0 || previewOn()) && !doc.hidden) schedule() }), scanMs)
  const unsubscribePreview = typeof preview?.subscribe === 'function' ? preview.subscribe(guard(schedule)) : null
  const pollTimer = win.setInterval(refresh, pollMs)
  const unsubscribe = typeof subscribeRev === 'function' ? subscribeRev(refresh) : null
  refresh()

  return function dispose() {
    if (disposed) return
    disposed = true
    if (frame) win.cancelAnimationFrame(frame)
    win.clearInterval(scanTimer)
    win.clearInterval(pollTimer)
    try { unsubscribe?.() } catch { /* ignore */ }
    try { unsubscribePreview?.() } catch { /* ignore */ }
    doc.removeEventListener('scroll', onScroll, true)
    doc.removeEventListener('focusin', onFocus)
    doc.removeEventListener('focusout', onFocus)
    win.removeEventListener('resize', burst)
    doc.removeEventListener('transitionend', burst, true)
    doc.removeEventListener('animationend', burst, true)
    doc.removeEventListener('transitionrun', burst, true)
    for (const id of burstTimers) win.clearTimeout(id)
    burstTimers.clear()
    mutation?.disconnect()
    resize?.disconnect()
    for (const entry of rowListeners.values()) entry.remove()
    rowListeners.clear()
    rowState.clear()
    badges.clear()
    layer.remove()
  }
}
