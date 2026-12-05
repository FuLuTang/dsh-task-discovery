// Workspace badges in DSH's left sidebar: how many suggestions are in each workspace's own list
// (GET /queue), drawn on the workspace row itself.
//
// Mechanism (revision after the mobile feedback): no overlay and no JS positioning. We write CSS
// rules into OUR OWN <style> element only; each workspace with a count gets a pseudo-element
// (::after) on its row. DSH's DOM is never touched or even read: the badge scrolls with the row
// natively (no lag on mobile), inherits the row's text colour (white in dark, black in light), and
// takes part in the row's flex layout, so the title's ellipsis makes room for it.
//
// DSH conventions relied on (DSH 0.2.3-alpha.3, dsh-client-ui-workspace/src/client/rows):
//  - workspace row: [role="treeitem"][data-row-key="workspace:<workspaceId>"] (Rows.tsx:214-216);
//    the key is the workspaceId (tree.ts:367-369), '' for the ungrouped bucket (skipped);
//  - the row is a flex container (Rows.module.css:1-16) whose children are the folder slot, the
//    chevron slot, the title block (.projectText, flex:1 / min-width:0) and, LAST, the action strip
//    (.rowActions, Rows.tsx:242-258); the row uses neither ::before nor ::after;
//  - the action strip shows on hover / open menu on hover devices and always on hoverless ones
//    (Rows.module.css:264-275, 326-331); the menu button carries aria-haspopup="menu" +
//    aria-expanded (ui-context-menu Button.tsx:40-41).

const ID_RE = /^[A-Za-z0-9_.:-]{1,200}$/
const ROW = id => `[role="treeitem"][data-row-key="workspace:${id}"]`

/** workspaceId from a row's data-row-key; null for the ungrouped bucket or anything unexpected. */
export function parseWorkspaceId(rowKey) {
  if (typeof rowKey !== 'string' || !rowKey.startsWith('workspace:')) return null
  const id = rowKey.slice('workspace:'.length)
  return ID_RE.test(id) ? id : null
}

/** Whether an id may go into a selector string verbatim (no quotes, backslashes or spaces). */
export function safeWorkspaceId(id) {
  return typeof id === 'string' && ID_RE.test(id)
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
 * Sample counts for "Preview layout": one digit, a 0 (no badge), two digits, 99+, assigned in the
 * order of the workspace list (GET /workspaces), so they are the same every time.
 */
export const SAMPLE_COUNTS = Object.freeze([1, 3, 0, 12, 150])

/** @param {string[]} ids @returns {Map<string, number>} */
export function sampleCounts(ids) {
  const out = new Map()
  ids.forEach((id, i) => out.set(id, SAMPLE_COUNTS[i % SAMPLE_COUNTS.length]))
  return out
}

/**
 * The stylesheet text for the given counts. Only rows with a count get a pseudo-element; a row
 * without one gets no rule at all. Content is digits or "99+" only, with empty alternative text
 * so screen readers do not read it out (`content: "3" / ""`; older engines keep the first
 * declaration).
 * @param {Map<string, number>} counts
 * @returns {string}
 */
export function badgeRules(counts) {
  const entries = []
  for (const [id, count] of counts) {
    const text = badgeText(count)
    if (text === null || !safeWorkspaceId(id)) continue
    entries.push({ id, text })
  }
  if (entries.length === 0) return ''
  const rows = entries.map(e => ROW(e.id))
  const after = rows.map(r => `${r}::after`).join(',\n')
  const lines = [
    '/* dsh-task-discovery: sidebar workspace badges (generated) */',
    // The action strip stays last, the badge sits right before it (after the title block).
    `${rows.map(r => `${r} > span:last-child`).join(',\n')} { order: 2; }`,
    `${after} {`,
    '  flex: none;',
    '  order: 1;',
    // A block container (not flex): text-box trimming below only applies to block containers and
    // inline boxes, so on the former inline-flex it did nothing and the digits sat on the line
    // box's baseline, up to 1.7px off vertically depending on the font (measured in headless
    // Chromium at DPR 1/1.25/1.5/2). align-content centres the trimmed line; line-height = inner
    // height keeps it centred as a plain line where neither is supported.
    '  display: block;',
    '  align-content: center;',
    '  text-align: center;',
    '  box-sizing: border-box;',
    '  min-width: 14px;',
    '  height: 14px;',
    '  margin-inline-start: 4px;',
    '  padding: 0;',
    // Dashed outline + number in the row's own text colour, no fill.
    '  border: 1px dashed currentColor;',
    '  border-radius: 7px;',
    '  color: inherit;',
    // Latin digits first: CJK fonts put uneven space above and below digits.
    '  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif;',
    '  font-size: 9px;',
    '  font-weight: 600;',
    '  font-variant-numeric: tabular-nums;',
    '  letter-spacing: 0;',
    '  line-height: 12px;',
    '  vertical-align: middle;',
    '  white-space: nowrap;',
    '  pointer-events: none;',
    '}',
    // Where supported (Chrome/Edge 133+, Safari 18.2+), trim the line box to the digits (cap height
    // to baseline) so the ink, not the font's ascent/descent, is what gets centred.
    '@supports (text-box: trim-both cap alphabetic) {',
    `  ${after} { text-box: trim-both cap alphabetic; }`,
    '}',
    // Side padding only from two digits on (a pill); one digit stays a circle.
    ...entries.map(e => `${ROW(e.id)}::after { content: "${e.text}"; content: "${e.text}" / ""; padding-inline: ${e.text.length > 1 ? '3px' : '0'}; }`),
    // Hover devices: the action buttons appear on hover / focus / open menu; the badge makes way.
    '@media (hover: hover) {',
    `  ${rows.map(r => `${r}:hover::after,\n  ${r}:focus-within::after,\n  ${r}:has([aria-haspopup="menu"][aria-expanded="true"])::after`).join(',\n  ')} {`,
    '    display: none;',
    '  }',
    '}',
    // Hoverless devices keep the buttons; the badge simply stays to their left (order above).
  ]
  return lines.join('\n')
}

/**
 * Install the badges: one <style> element of our own, rewritten when the counts, the preview
 * switch or the workspace list change. Removed on dispose.
 * @param {{
 *   doc?: Document,
 *   loadCounts: () => Promise<Map<string, number>>,
 *   loadWorkspaceIds?: () => Promise<string[]>,
 *   subscribeRev?: (fn: () => void) => () => void,
 *   preview?: {getSnapshot: () => boolean, subscribe: (fn: () => void) => () => void},
 *   setInterval?: Function, clearInterval?: Function, pollMs?: number,
 * }} options
 * @returns {() => void}
 */
export function installSidebarBadges({
  doc = document, loadCounts, loadWorkspaceIds, subscribeRev, preview,
  setInterval: setTimer = globalThis.setInterval, clearInterval: clearTimer = globalThis.clearInterval,
  pollMs = 60_000,
}) {
  let disposed = false
  const style = doc.createElement('style')
  style.setAttribute('data-plugin-css', 'dsh-task-discovery:sidebar-badges')
  doc.head.appendChild(style)

  let counts = new Map()
  let workspaceIds = []
  const previewOn = () => {
    try { return !!preview?.getSnapshot() } catch { return false }
  }
  const render = () => {
    if (disposed) return
    const css = badgeRules(previewOn() ? sampleCounts(workspaceIds) : counts)
    if (style.textContent !== css) style.textContent = css
  }
  const refresh = async () => {
    try { counts = await loadCounts() } catch { counts = new Map() }
    if (previewOn() && typeof loadWorkspaceIds === 'function') {
      try { workspaceIds = await loadWorkspaceIds() } catch { workspaceIds = [] }
    }
    render()
  }
  const onPreview = () => {
    if (previewOn() && workspaceIds.length === 0) void refresh()
    else render()
  }

  const timer = setTimer(() => { void refresh() }, pollMs)
  const unsubscribeRev = typeof subscribeRev === 'function' ? subscribeRev(() => { void refresh() }) : null
  const unsubscribePreview = typeof preview?.subscribe === 'function' ? preview.subscribe(onPreview) : null
  void refresh()

  return function dispose() {
    if (disposed) return
    disposed = true
    clearTimer(timer)
    try { unsubscribeRev?.() } catch { /* ignore */ }
    try { unsubscribePreview?.() } catch { /* ignore */ }
    style.remove()
  }
}
