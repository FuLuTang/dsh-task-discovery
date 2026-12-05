import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ROW_SELECTOR, badgeAnchor, badgeText, countsFromQueue, createRowState, installSidebarBadges, parseWorkspaceId,
} from '../client/src/sidebar/badges.js'

test('workspaceId from data-row-key; the ungrouped bucket and odd values are skipped', () => {
  assert.equal(parseWorkspaceId('workspace:ws_3f2a'), 'ws_3f2a')
  assert.equal(parseWorkspaceId('workspace:0b9c-11ef'), '0b9c-11ef')
  assert.equal(parseWorkspaceId('workspace:'), null, 'ungrouped bucket (key "")')
  assert.equal(parseWorkspaceId('session:abc'), null)
  assert.equal(parseWorkspaceId('workspace:bad id'), null)
  assert.equal(parseWorkspaceId(null), null)
  assert.equal(ROW_SELECTOR, '[role="treeitem"][data-row-key^="workspace:"]')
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
  assert.equal(badgeText(counts.get('a')), '2')
  assert.equal(badgeText(counts.get('c')), '99+')
  assert.equal(badgeText(99), '99')
  assert.equal(badgeText(counts.get('b')), null, '0 shows nothing')
  assert.equal(badgeText(undefined), null)
  assert.equal(countsFromQueue(queue, { state: 'disabled' }).size, 0)
  assert.equal(countsFromQueue(null, { state: 'ok' }).size, 0)
  // Shown on unconfigured / frozen too: the queue belongs to the plugin, not the main conversation.
  assert.equal(countsFromQueue(queue, { state: 'unconfigured' }).size, 2)
})

test('badge sits at the row\'s right end (where the hover buttons appear), vertically centred', () => {
  const rowRect = { top: 100, bottom: 132, right: 260 }
  // Rows.module.css: padding 0 8px, border-inline 4px (paint inset) → content right = 260 - 4 - 8.
  assert.deepEqual(badgeAnchor({ rowRect, paddingRight: 8, borderRight: 4 }), { left: 248, top: 116 })
  // A scrollbar / narrower scroll area on the right: kept 2px inside it.
  assert.deepEqual(badgeAnchor({ rowRect, paddingRight: 8, borderRight: 4, clipRight: 240 }), { left: 238, top: 116 })
  assert.deepEqual(badgeAnchor({ rowRect }), { left: 260, top: 116 })
})

test('a row\'s badge hides while hovered, focused, or its menu is open', () => {
  const s = createRowState()
  assert.equal(s.hidden('a'), false)
  s.enter('a')
  assert.equal(s.hidden('a'), true, 'hover shows the row buttons: get out of the way')
  assert.equal(s.hidden('b'), false, 'other rows unaffected')
  s.leave('a')
  assert.equal(s.hidden('a'), false)
  s.openMenu('a')
  assert.equal(s.hidden('a'), true)
  s.closeMenu()
  assert.equal(s.hidden('a', { focused: true }), true)
  assert.equal(s.hidden('a', { menuButtonExpanded: true }), true)
  assert.equal(s.hidden('a', {}), false)
})

// Minimal DOM / window stand-ins that record listeners, to check the lifecycle.
function fakeEnv({ rows = [] } = {}) {
  const listeners = new Map()
  const track = target => ({
    addEventListener(type, fn) { listeners.set(`${target}:${type}:${listeners.size}`, { target, type, fn }) },
    removeEventListener(type, fn) {
      for (const [k, v] of listeners) if (v.target === target && v.type === type && v.fn === fn) { listeners.delete(k); break }
    },
  })
  const children = []
  const body = { appendChild(el) { children.push(el); el.parent = body }, children }
  const doc = {
    ...track('doc'),
    body,
    hidden: false,
    activeElement: null,
    createElement() {
      const el = { style: {}, attrs: {}, kids: [], setAttribute(k, v) { this.attrs[k] = v }, appendChild(c) { this.kids.push(c) }, replaceChildren() { this.kids = [] }, remove() { const i = children.indexOf(this); if (i >= 0) children.splice(i, 1) } }
      return el
    },
    querySelectorAll: () => rows,
    querySelector: () => null,
  }
  const intervals = new Set()
  const win = {
    ...track('win'),
    innerWidth: 1200,
    innerHeight: 800,
    requestAnimationFrame: (fn) => { queueMicrotask(fn); return 1 },
    cancelAnimationFrame() {},
    setInterval: (fn, ms) => { const id = { fn, ms }; intervals.add(id); return id },
    clearInterval: id => intervals.delete(id),
  }
  return { doc, win, listeners, intervals, children }
}

test('install and dispose: our own layer only; every listener, timer and subscription is removed', async () => {
  const env = fakeEnv()
  let unsubscribed = 0
  const dispose = installSidebarBadges({
    doc: env.doc,
    win: env.win,
    loadCounts: async () => new Map([['a', 3]]),
    subscribeRev: () => () => { unsubscribed += 1 },
  })
  await new Promise(r => setTimeout(r, 10))
  assert.equal(env.children.length, 1, 'one layer appended to <body>')
  assert.equal(env.children[0].attrs['aria-hidden'], 'true')
  assert.ok(env.listeners.size > 0)
  assert.ok(env.intervals.size > 0)
  dispose()
  assert.equal(env.children.length, 0, 'layer removed')
  assert.equal(env.listeners.size, 0, 'listeners removed')
  assert.equal(env.intervals.size, 0, 'timers cleared')
  assert.equal(unsubscribed, 1)
  dispose() // idempotent
})

test('failures stay silent: a failing data load or a DOM read error never throws', async () => {
  const env = fakeEnv()
  const dispose = installSidebarBadges({ doc: env.doc, win: env.win, loadCounts: async () => { throw new Error('offline') } })
  await new Promise(r => setTimeout(r, 10))
  dispose()
  const broken = fakeEnv()
  broken.doc.querySelectorAll = () => { throw new Error('DSH changed') }
  const debug = console.debug
  let logged = 0
  console.debug = () => { logged += 1 }
  try {
    const d2 = installSidebarBadges({ doc: broken.doc, win: broken.win, loadCounts: async () => new Map([['a', 1]]) })
    await new Promise(r => setTimeout(r, 10))
    d2()
  } finally {
    console.debug = debug
  }
  assert.equal(logged, 1, 'one debug line, no exception')
})

import { SAMPLE_COUNTS, sampleCounts } from '../client/src/sidebar/badges.js'

test('preview sample counts: deterministic by row order, covering one digit, 0 (no badge), two digits and 99+', () => {
  const counts = sampleCounts(['a', 'b', 'c', 'd', 'e', 'f'])
  assert.deepEqual([...counts], [['a', 1], ['b', 3], ['c', 0], ['d', 12], ['e', 150], ['f', 1]])
  assert.deepEqual(sampleCounts(['a', 'b', 'c', 'd', 'e', 'f']), counts, 'same every time')
  const texts = SAMPLE_COUNTS.map(badgeText)
  assert.ok(texts.some(t => t && t.length === 2) && texts.includes('99+'))
  assert.ok(texts.includes(null), 'one sample row shows no badge (0)')
})

test('preview switch: subscribed while installed, unsubscribed on dispose', async () => {
  const env = fakeEnv()
  let subs = 0
  const preview = { getSnapshot: () => true, subscribe: () => { subs += 1; return () => { subs -= 1 } } }
  const dispose = installSidebarBadges({ doc: env.doc, win: env.win, loadCounts: async () => new Map(), preview })
  assert.equal(subs, 1)
  dispose()
  assert.equal(subs, 0)
})

import { isTransparent } from '../client/src/sidebar/badges.js'
import { BADGES_STORAGE_KEY, createBadgesSource } from '../client/src/dock/preview.js'

test('badge underlay only where it is needed: transparent rows only', () => {
  assert.equal(isTransparent('rgba(0, 0, 0, 0)'), true)
  assert.equal(isTransparent('transparent'), true)
  assert.equal(isTransparent(''), true)
  assert.equal(isTransparent('rgb(240, 240, 240)'), false, 'a selected / highlighted row keeps its own colour')
  assert.equal(isTransparent('rgba(0, 0, 0, 0.05)'), false)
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
  assert.equal(memory.has(BADGES_STORAGE_KEY), false, 'default is not stored')
})

import { readFile } from 'node:fs/promises'

test('badge style: dashed outline + number in the title text colour, no fill, no fading (samples too)', async () => {
  const css = await readFile(new URL('../client/src/styles/sidebar.css', import.meta.url), 'utf8')
  const rule = sel => css.match(new RegExp(`${sel.replace(/[.[\]'=]/g, m => `\\${m}`)}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
  const base = rule(".tdb-badge")
  assert.match(base, /border:\s*1px dashed var\(--dsw-alias-label-primary\)/)
  assert.match(base, /color:\s*var\(--dsw-alias-label-primary\)/)
  assert.doesNotMatch(base, /background/, 'no fill')
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /opacity/, 'nothing greys the badge out')
})
