import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  emptyLists, newWorkspaceEntry, addToList, setList, removeFromAllLists, repairLists, syncWorkspaces,
  updateWorkspace, selectDisplayEvents, toItemView, findScope,
} from '../host/core/lists.js'

const T0 = 1_760_000_000_000
const ev = (id, over = {}) => ({
  id, title: id, prompt: `prompt ${id}`, channelId: 'ch', icon: null, anchor: null,
  createdAt: T0, verifiedAt: T0, firstShownAt: null, lastShownAt: null, shownDays: 0, status: 'active', statusReason: null, statusAt: null, ...over,
})
const map = (...evs) => new Map(evs.map((e) => [e.id, e]))

test('addToList respects cap, position, unknown scope and duplicates', () => {
  let lists = emptyLists()
  lists = addToList(lists, 'global', 'a', { listCap: 2 }).lists
  lists = addToList(lists, 'global', 'b', { listCap: 2, position: 0 }).lists
  assert.deepEqual(lists.global, ['b', 'a'])
  assert.equal(addToList(lists, 'global', 'c', { listCap: 2 }).code, 'list-full')
  assert.equal(addToList(lists, 'global', 'a', { listCap: 5 }).code, 'already-listed')
  assert.equal(addToList(lists, 'nope', 'z', { listCap: 5 }).code, 'unknown-scope')
})

test('setList reorders, moves between scopes, and validates', () => {
  const events = map(ev('a'), ev('b'), ev('c'), ev('s', { status: 'skipped' }))
  const lists = { global: ['a', 'b'], workspaces: { w: newWorkspaceEntry('w', { eventIds: ['c'] }) } }
  const opts = { listCap: 3, eventsById: events }
  const r = setList(lists, 'global', ['b', 'a'], opts)
  assert.ok(r.ok)
  assert.deepEqual(r.lists.global, ['b', 'a'])
})

test('setList move semantics and error codes', () => {
  const events = map(ev('a'), ev('b'), ev('c'), ev('s', { status: 'skipped' }))
  const lists = { global: ['a', 'b'], workspaces: { w: newWorkspaceEntry('w', { eventIds: ['c'] }) } }
  const opts = { listCap: 3, eventsById: events }
  const moved = setList(lists, 'w', ['a', 'c'], opts)
  assert.ok(moved.ok, JSON.stringify(moved))
  assert.deepEqual(moved.lists.workspaces.w.eventIds, ['a', 'c'])
  assert.deepEqual(moved.lists.global, ['b'])
  assert.deepEqual(moved.moved, ['a'])
  assert.equal(setList(lists, 'global', ['a'], opts).code, 'missing-ids')
  assert.equal(setList(lists, 'global', ['a', 'a', 'b'], opts).code, 'duplicate-ids')
  assert.equal(setList(lists, 'global', ['a', 'b', 's'], opts).code, 'not-active')
  assert.equal(setList(lists, 'global', ['a', 'b', 'zz'], opts).code, 'not-active')
  assert.equal(setList(lists, 'global', ['a', 'b', 'c'], { ...opts, listCap: 2 }).code, 'list-full')
  assert.equal(setList(lists, 'global', 'a', opts).code, 'invalid-ids')
  assert.equal(setList(lists, 'x', [], opts).code, 'unknown-scope')
  // plain-object lookup works too
  assert.ok(setList(lists, 'global', ['b', 'a'], { listCap: 3, eventsById: { a: ev('a'), b: ev('b') } }).ok)
})

test('removeFromAllLists and findScope', () => {
  const lists = { global: ['a'], workspaces: { w: newWorkspaceEntry('w', { eventIds: ['b'] }) } }
  assert.equal(findScope(lists, 'b'), 'w')
  assert.equal(findScope(lists, 'z'), null)
  const r = removeFromAllLists(lists, 'b')
  assert.ok(r.removed)
  assert.deepEqual(r.lists.workspaces.w.eventIds, [])
  assert.equal(removeFromAllLists(lists, 'z').lists, lists)
})

test('repairLists drops dangling ids and reports unlisted actives', () => {
  const events = map(ev('a'), ev('b'), ev('s', { status: 'clicked' }), ev('orphan'))
  const r = repairLists(/** @type {any} */ ({ global: ['a', 'missing', 's', 'a'], workspaces: { w: { type: 'weird', eventIds: ['b', 'a'] }, bad: 3 } }), events)
  assert.deepEqual(r.lists.global, ['a'])
  assert.deepEqual(r.lists.workspaces.w.eventIds, ['b'])
  assert.equal(r.lists.workspaces.w.type, 'general')
  assert.ok(!('bad' in r.lists.workspaces))
  assert.deepEqual(r.unlisted, ['orphan'])
  assert.deepEqual(r.dropped.sort(), ['a', 'a', 'missing', 's'].sort())
})

test('syncWorkspaces adds, keeps, removes (events not migrated) and handles internal', () => {
  const lists = {
    global: ['g1'],
    workspaces: {
      keep: newWorkspaceEntry('keep', { type: 'dedicated', classified: true, description: 'd' }),
      gone: newWorkspaceEntry('gone', { eventIds: ['x', 'y'] }),
    },
  }
  const r = syncWorkspaces(lists, [{ id: 'keep' }, { id: 'new' }, { id: 'mine' }], { internalIds: ['mine'] })
  assert.ok(r.changed)
  assert.deepEqual(r.added, ['new', 'mine'])
  assert.deepEqual(r.removed, ['gone'])
  assert.deepEqual(r.removedEventIds, ['x', 'y'])
  assert.deepEqual(r.lists.global, ['g1'], 'not moved to global')
  assert.equal(r.lists.workspaces.keep.type, 'dedicated')
  assert.deepEqual(r.lists.workspaces.new, { id: 'new', type: 'general', description: '', classified: false, eventIds: [] })
  assert.equal(r.lists.workspaces.mine.type, 'excluded')
  const same = syncWorkspaces(r.lists, [{ id: 'keep' }, { id: 'new' }, { id: 'mine' }], { internalIds: ['mine'] })
  assert.equal(same.changed, false)
  assert.equal(same.lists, r.lists)
  const reclassify = syncWorkspaces(r.lists, [{ id: 'keep' }, { id: 'new' }, { id: 'mine' }], { internalIds: ['new', 'mine'] })
  assert.equal(reclassify.lists.workspaces.new.type, 'excluded')
})

test('旧工作区初次同步以已有对话为起点，初次分类重算起点，重载保留', () => {
  const old = { global: [], workspaces: { w: newWorkspaceEntry('w') } }
  const { lists } = syncWorkspaces(old, [{ id: 'w', sessionCount: 19 }])
  assert.deepEqual(lists.workspaces.w.recheck, { base: 19, step: 2 })
  const r = updateWorkspace(lists, 'w', { type: 'general' }, { setBy: 'agent', sessionCount: 20 })
  assert.deepEqual(repairLists(r.lists, []).lists.workspaces.w.recheck, { base: 20, step: 2 })
  assert.equal(updateWorkspace(r.lists, 'w', { type: 'general' }, { setBy: 'user' }).workspace.recheck, undefined)
})

test('updateWorkspace validation and classification', () => {
  const lists = { global: [], workspaces: { w: newWorkspaceEntry('w') } }
  const r = updateWorkspace(lists, 'w', { type: 'dedicated', description: 'repo X' })
  assert.ok(r.ok)
  assert.equal(r.workspace.classified, true)
  assert.equal(updateWorkspace(lists, 'z', {}).code, 'unknown-workspace')
  assert.equal(updateWorkspace(lists, 'w', { type: 'other' }).code, 'invalid-input')
  assert.equal(updateWorkspace(lists, 'w', { foo: 1 }).code, 'invalid-input')
  assert.equal(updateWorkspace(lists, 'w', { description: 5 }).code, 'invalid-input')
  assert.equal(updateWorkspace(lists, 'w', { type: 'general' }, { internal: true }).code, 'internal-workspace')
  assert.equal(updateWorkspace(lists, 'w', { description: 'x' }, { internal: true }).code, 'internal-workspace')
  const manual = updateWorkspace(r.lists, 'w', { type: 'general' }, { setBy: 'user' })
  assert.equal(repairLists(manual.lists, []).lists.workspaces.w.setBy, 'user')
})

test('display rule: every branch', () => {
  const events = map(ev('g1'), ev('g2'), ev('g3'), ev('d1'), ev('d2'), ev('dead', { status: 'skipped' }))
  const lists = {
    global: ['g1', 'dead', 'g2', 'd1', 'g3'],
    workspaces: {
      ded: newWorkspaceEntry('ded', { type: 'dedicated', classified: true, eventIds: ['d1', 'dead', 'd2'] }),
      gen: newWorkspaceEntry('gen', { type: 'general', classified: true, eventIds: ['d1'] }),
      exc: newWorkspaceEntry('exc', { type: 'excluded', classified: true, eventIds: ['d1'] }),
      unc: newWorkspaceEntry('unc', { type: 'dedicated', classified: false, eventIds: ['d1'] }),
    },
  }
  const base = { pluginState: /** @type {const} */ ('ok'), lists, eventsById: events, maxItems: 3 }
  const ids = (/** @type {any} */ o) => selectDisplayEvents({ ...base, ...o }).map((e) => e.id)
  assert.deepEqual(ids({ pluginState: 'unconfigured', workspaceId: null }), ['g1', 'g2', 'd1'], 'a missing main conversation or model does not hide the queue')
  assert.deepEqual(ids({ pluginState: 'error', workspaceId: null }), ['g1', 'g2', 'd1'], 'model unavailable: still shown')
  assert.deepEqual(ids({ pluginState: 'error', storeFailed: true, workspaceId: null }), [])
  assert.deepEqual(ids({ pluginState: 'disabled', workspaceId: null }), [])
  assert.deepEqual(ids({ workspaceId: 'exc' }), [])
  assert.deepEqual(ids({ workspaceId: 'ded' }), ['d1', 'd2', 'g1'], 'dedicated first, then global (dedup, skip tombstones)')
  assert.deepEqual(ids({ workspaceId: 'ded', maxItems: 1 }), ['d1'])
  assert.deepEqual(ids({ workspaceId: 'gen' }), ['g1', 'g2', 'd1'], 'general = global only, tombstones skipped')
  assert.deepEqual(ids({ workspaceId: 'unc' }), ['g1', 'g2', 'd1'], 'unclassified = general')
  assert.deepEqual(ids({ workspaceId: 'unknown' }), ['g1', 'g2', 'd1'])
  assert.deepEqual(ids({ workspaceId: null }), ['g1', 'g2', 'd1'])
})

test('display rule: pushed items (pushGlobal) come after the own list and before the global list', () => {
  const events = map(
    ev('g1'), ev('g2'),
    ev('a1'), ev('a2', { pushGlobal: true }), ev('a3', { pushGlobal: true }),
    ev('b1', { pushGlobal: true }), ev('b2'),
    ev('x1', { pushGlobal: true }),
    ev('gp', { pushGlobal: true }),
    ev('dead', { pushGlobal: true, status: 'clicked' }),
  )
  const lists = {
    global: ['g1', 'gp', 'g2'],
    workspaces: {
      a: newWorkspaceEntry('a', { type: 'dedicated', classified: true, eventIds: ['a1', 'a3', 'dead', 'a2'] }),
      b: newWorkspaceEntry('b', { type: 'general', classified: true, eventIds: ['b2', 'b1'] }),
      x: newWorkspaceEntry('x', { type: 'excluded', classified: true, eventIds: ['x1'] }),
    },
  }
  const base = { pluginState: /** @type {const} */ ('ok'), lists, eventsById: events, maxItems: 10 }
  const ids = (/** @type {any} */ o) => selectDisplayEvents({ ...base, ...o }).map((e) => e.id)
  assert.deepEqual(ids({ workspaceId: 'a' }), ['a1', 'a3', 'a2', 'b1', 'x1', 'g1', 'gp', 'g2'], 'own list, then pushed items of other workspaces in workspace and list order (own ones not repeated), then global; pushGlobal on a global item changes nothing')
  assert.deepEqual(ids({ workspaceId: 'b' }), ['a3', 'a2', 'b1', 'x1', 'g1', 'gp', 'g2'], 'a general workspace: its own pushed item still appears, in workspace order')
  assert.deepEqual(ids({ workspaceId: null }), ['a3', 'a2', 'b1', 'x1', 'g1', 'gp', 'g2'], 'no workspace: pushed items too')
  assert.deepEqual(ids({ workspaceId: 'x' }), [], 'an excluded workspace still shows nothing')
  assert.deepEqual(ids({ workspaceId: 'a', maxItems: 4 }), ['a1', 'a3', 'a2', 'b1'])
})

test('toItemView icon fallback chain', () => {
  const e = ev('a', { anchor: { externalId: 'x', url: 'https://u' } })
  assert.deepEqual(toItemView(e, { name: 'Mail', icon: 'mail' }), { id: 'a', title: 'a', prompt: 'prompt a', detail: 'prompt a', kind: 'reminder', icon: 'mail', channelName: 'Mail', channelIcon: 'mail', verifiedAt: T0 }, 'no separate link: links are inline in the title')
  assert.equal(toItemView(e, undefined).channelIcon, null)
  assert.equal(toItemView({ ...e, icon: 'star' }, { name: 'Mail', icon: 'mail' }).icon, 'star')
  assert.equal(toItemView(e, undefined).icon, 'sparkles')
  assert.ok(!('url' in toItemView(ev('b'), null)))
})

test('toItemView: prompt and detail fall back to each other for display and use only', () => {
  const both = toItemView(ev('a', { prompt: 'for the agent', detail: 'for the person' }), null)
  assert.equal(both.prompt, 'for the agent')
  assert.equal(both.detail, 'for the person')
  const noPrompt = ev('b', { prompt: null, detail: 'for the person' })
  assert.deepEqual([toItemView(noPrompt, null).prompt, toItemView(noPrompt, null).detail], ['for the person', 'for the person'])
  assert.equal(noPrompt.prompt, null, 'the event itself keeps its null')
  const noDetail = ev('c', { detail: null })
  assert.equal(toItemView(noDetail, null).detail, 'prompt c')
  assert.equal(noDetail.detail, null)
})

test('toItemView: kind is handed over; a channel-less discovery shows an empty channel', () => {
  const d = toItemView(ev('d', { kind: 'discovery', channelId: null }), undefined)
  assert.deepEqual([d.kind, d.channelName, d.channelIcon], ['discovery', '', null])
  assert.ok(!('actionLabel' in d))
  assert.ok(!('shortTitle' in d))
  const old = toItemView(ev('o'), null)
  assert.equal(old.kind, 'reminder', 'events from before kinds are reminders')
})

test('display rule: strict list order; a discovery further down does not take a place', () => {
  const events = map(ev('r1'), ev('r2'), ev('r3'), ev('r4'), ev('f1', { kind: 'discovery' }))
  const lists = { global: ['r1', 'r2', 'r3', 'r4', 'f1'], workspaces: {} }
  const ids = (/** @type {any} */ o) => selectDisplayEvents({ pluginState: 'ok', lists, eventsById: events, workspaceId: null, maxItems: 3, ...o }).map((e) => e.id)
  assert.deepEqual(ids({}), ['r1', 'r2', 'r3'])
  const early = map(ev('f1', { kind: 'discovery' }), ev('r1'), ev('r2'), ev('r3'))
  assert.deepEqual(selectDisplayEvents({ pluginState: 'ok', lists: { global: ['f1', 'r1', 'r2', 'r3'], workspaces: {} }, eventsById: early, workspaceId: null, maxItems: 3 }).map((e) => e.id), ['f1', 'r1', 'r2'])
})
