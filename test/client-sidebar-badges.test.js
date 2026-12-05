import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  SAMPLE_COUNTS, badgeRules, badgeText, countsFromQueue, installSidebarBadges, parseWorkspaceId, safeWorkspaceId, sampleCounts,
} from '../client/src/sidebar/badges.js'
import { BADGES_STORAGE_KEY, createBadgesSource } from '../client/src/dock/preview.js'

test('workspaceId from data-row-key; the ungrouped bucket and odd values are skipped', () => {
  assert.equal(parseWorkspaceId('workspace:ws_3f2a'), 'ws_3f2a')
  assert.equal(parseWorkspaceId('workspace:'), null, 'ungrouped bucket (key "")')
  assert.equal(parseWorkspaceId('session:abc'), null)
  assert.equal(parseWorkspaceId('workspace:bad id'), null)
})

test('counts: active items per workspace list, 99+, nothing while the plugin is off', () => {
  const queue = {
    global: [{ id: 'g', status: 'active' }],
    workspaces: {
      a: [{ id: '1', status: 'active' }, { id: '2', status: 'active' }],
      b: [],
      c: Array.from({ length: 120 }, (_, i) => ({ id: `c${i}`, status: 'active' })),
      d: [{ id: 'x', status: 'invalid' }],
    },
  }
  const counts = countsFromQueue(queue, { state: 'ok' })
  assert.deepEqual([...counts], [['a', 2], ['c', 120]])
  assert.equal(badgeText(120), '99+')
  assert.equal(badgeText(99), '99')
  assert.equal(badgeText(0), null)
  assert.equal(countsFromQueue(queue, { state: 'disabled' }).size, 0)
  assert.equal(countsFromQueue(queue, { state: 'unconfigured' }).size, 2, 'the queue belongs to the plugin')
})

test('rules: one pseudo-element per workspace with a count; 0 gets none; 99+; safe selectors only', () => {
  const css = badgeRules(new Map([['ws_a', 3], ['ws_b', 0], ['ws_c', 150], ['bad"id', 2], ['', 4]]))
  assert.match(css, /\[role="treeitem"\]\[data-row-key="workspace:ws_a"\]::after \{ content: "3"; content: "3" \/ "";/)
  assert.match(css, /data-row-key="workspace:ws_c"\]::after \{ content: "99\+"; content: "99\+" \/ "";/)
  assert.doesNotMatch(css, /ws_b/, 'a zero count gets no rule')
  assert.doesNotMatch(css, /bad"id|workspace:"\]/, 'unsafe or empty ids are skipped')
  assert.equal(safeWorkspaceId('a b'), false)
  assert.equal(safeWorkspaceId('0b9c-11ef'), true)
  assert.equal(badgeRules(new Map()), '', 'nothing to show: empty sheet')
})

test('rules: text-colour dashed outline, no fill; hidden on hover devices while the buttons show', () => {
  const css = badgeRules(new Map([['ws_a', 3]]))
  assert.match(css, /border: 1px dashed currentColor/)
  assert.match(css, /color: inherit/)
  assert.doesNotMatch(css, /background|opacity/)
  assert.match(css, /> span:last-child \{ order: 2; \}/, 'the action strip stays last, the badge sits before it')
  assert.match(css, /order: 1;/)
  // Digits centred: flex centring, circle for one digit, pill padding only for two or more.
  // Block container: text-box trimming does not apply to flex containers (measured: digits sat
  // up to 1.7px off vertically with inline-flex).
  assert.match(css, /display: block;\n  align-content: center;\n  text-align: center;/)
  assert.doesNotMatch(css, /inline-flex/)
  assert.match(css, /min-width: 14px;\n  height: 14px;/)
  assert.match(css, /line-height: 12px;/, 'inner height (14px - 2 x 1px border): a centred line without align-content')
  assert.match(css, /box-sizing: border-box/)
  assert.match(css, /text-box: trim-both cap alphabetic/)
  const two = badgeRules(new Map([['w', 12], ['v', 3]]))
  assert.match(two, /workspace:w"\]::after \{ content: "12"; content: "12" \/ ""; padding-inline: 3px; \}/)
  assert.match(two, /workspace:v"\]::after \{ content: "3"; content: "3" \/ ""; padding-inline: 0; \}/)
  assert.match(css, /@media \(hover: hover\) \{[\s\S]*:hover::after[\s\S]*:focus-within::after[\s\S]*aria-expanded="true"\]\)::after[\s\S]*display: none/)
  assert.doesNotMatch(css, /hover: none/, 'hoverless devices: no hiding, the badge stays left of the buttons')
})

test('preview sample counts: deterministic by workspace order, covering one digit, 0, two digits and 99+', () => {
  const counts = sampleCounts(['a', 'b', 'c', 'd', 'e', 'f'])
  assert.deepEqual([...counts], [['a', 1], ['b', 3], ['c', 0], ['d', 12], ['e', 150], ['f', 1]])
  const texts = SAMPLE_COUNTS.map(badgeText)
  assert.ok(texts.includes(null) && texts.includes('99+') && texts.some(t => t && t.length === 2))
})

function fakeDoc() {
  const head = { kids: [], appendChild(el) { this.kids.push(el); el.parent = this } }
  return {
    head,
    createElement: () => ({ attrs: {}, textContent: '', setAttribute(k, v) { this.attrs[k] = v }, remove() { const i = head.kids.indexOf(this); if (i >= 0) head.kids.splice(i, 1) } }),
  }
}

test('install writes only our own <style>; preview swaps in samples; dispose removes everything', async () => {
  const doc = fakeDoc()
  const timers = new Set()
  let previewValue = false
  const previewListeners = new Set()
  const preview = { getSnapshot: () => previewValue, subscribe: (fn) => { previewListeners.add(fn); return () => previewListeners.delete(fn) } }
  let revSubs = 0
  const dispose = installSidebarBadges({
    doc,
    loadCounts: async () => new Map([['ws_a', 2]]),
    loadWorkspaceIds: async () => ['ws_x', 'ws_y', 'ws_z'],
    subscribeRev: () => { revSubs += 1; return () => { revSubs -= 1 } },
    preview,
    setInterval: (fn) => { const id = { fn }; timers.add(id); return id },
    clearInterval: id => timers.delete(id),
  })
  await new Promise(r => setTimeout(r, 10))
  assert.equal(doc.head.kids.length, 1)
  const style = doc.head.kids[0]
  assert.match(style.textContent, /workspace:ws_a"\]::after \{ content: "2"/)
  previewValue = true
  for (const fn of previewListeners) fn()
  await new Promise(r => setTimeout(r, 10))
  assert.match(style.textContent, /workspace:ws_x"\]::after \{ content: "1"/)
  assert.doesNotMatch(style.textContent, /ws_a|ws_z/, 'real counts replaced; the 0 sample has no rule')
  dispose()
  assert.equal(doc.head.kids.length, 0, 'style removed')
  assert.equal(timers.size, 0)
  assert.equal(revSubs, 0)
  assert.equal(previewListeners.size, 0)
  dispose()
})

test('a failing data load leaves an empty sheet, never an exception', async () => {
  const doc = fakeDoc()
  const dispose = installSidebarBadges({ doc, loadCounts: async () => { throw new Error('offline') }, setInterval: () => 1, clearInterval: () => {} })
  await new Promise(r => setTimeout(r, 10))
  assert.equal(doc.head.kids[0].textContent, '')
  dispose()
})

test('"Sidebar badges" switch: on by default, browser-local, survives a reload', () => {
  const memory = new Map()
  const storage = { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v), removeItem: k => memory.delete(k) }
  const a = createBadgesSource(storage)
  assert.equal(a.getSnapshot(), true)
  a.set(false)
  assert.equal(memory.get(BADGES_STORAGE_KEY), '0')
  assert.equal(createBadgesSource(storage).getSnapshot(), false)
  a.set(true)
  assert.equal(memory.has(BADGES_STORAGE_KEY), false)
})
