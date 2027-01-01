import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStore, createMemoryBackend, createJsonFileBackend, StoreError, STORE_VERSION, monthBucket } from '../host/store.js'
import { createConfigService, storeConfigBackend, ConfigValidationError } from '../host/config.js'
import * as ops from '../host/ops.js'
import { builtinConversationChannel } from '../host/core/channels.js'
import { DEFAULT_CONFIG } from '../host/core/config-schema.js'

const T0 = Date.UTC(2026, 10, 20)
const ev = (id, over = {}) => ({
  id, title: id, prompt: 'p', channelId: 'ch', icon: null, anchor: null,
  createdAt: T0, verifiedAt: T0, firstShownAt: null, lastShownAt: null, shownDays: 0, status: 'active', statusReason: null, statusAt: null, ...over,
})
const gap = (id, over = {}) => ({
  id, what: 'a source this machine cannot read', kind: 'source',
  sightings: [{ at: T0, sessionId: 's1', note: 'wants information from the source' }],
  status: 'open', statusAt: T0, ...over,
})

async function tmp(t) {
  const dir = await mkdtemp(join(tmpdir(), 'td-store-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('旧条目和主对话待收反馈读取时合并过时和时机不对', async () => {
  const events = ['outdated', 'timing'].map(downReason => ev(downReason, { status: 'skipped', statusReason: 'not-interested', statusAt: T0, downReason }))
  const feedbackQueue = events.map(({ id, downReason }) => ({ eventId: id, kind: 'skipped', reason: 'not-interested', downReason }))
  const store = createStore({ now: () => T0, backend: createMemoryBackend({ events, state: { feedbackQueue } }) })
  await store.load()
  assert.deepEqual(store.listEvents().map(e => e.downReason), ['bad_timing', 'bad_timing'])
  assert.deepEqual(store.getState().feedbackQueue.map(f => f.downReason), ['bad_timing', 'bad_timing'])
  await store.close()
})

test('重启后保留压缩摘要、操作日志、超额日期和调用用量', async t => {
  const dir = await tmp(t)
  const open = () => createStore({ backend: createJsonFileBackend({ dir }), now: () => T0 })
  const store = open()
  await store.load()
  const row = { at: T0, target: 'main', source: 'auto', status: 'success', beforeTokens: 50000, afterTokens: 9000, reason: null, error: null }
  await ops.recordCompactionOp(store, row, { chargeAt: T0, tz: 0, extraDay: '2026-11-20' })
  await store.close()
  const next = open()
  await next.load()
  assert.deepEqual(next.getState().lastCompaction, row)
  assert.deepEqual(next.listLog().items[0].compaction, row)
  assert.equal(next.getState().extraCompactionDay, '2026-11-20')
  assert.equal(next.getState().usage['2026-11-20'].calls, 1)
  await next.close()
})

test('memory store: transaction, rev bump, frozen reads, subscribe', async () => {
  const backend = createMemoryBackend()
  const store = createStore({ backend, now: () => T0 })
  await store.load()
  const changes = []
  store.subscribe((c) => changes.push(c))
  await store.transact((tx) => {
    tx.putEvent(ev('a'))
    tx.state.lists.global.push('a')
  })
  assert.equal(store.getState().rev, 1)
  assert.deepEqual(store.getState().lists.global, ['a'])
  assert.ok(Object.isFrozen(store.getEvent('a')))
  assert.throws(() => { /** @type {any} */ (store.getState()).notes = 'x' })
  assert.equal(changes.length, 1)
  assert.ok(changes[0].revChanged)
  assert.deepEqual(changes[0].events, ['a'])
  // notes only: persisted, no rev bump
  await store.transact((tx) => { tx.state.notes = 'hello' })
  assert.equal(store.getState().rev, 1)
  assert.equal(changes.at(-1).revChanged, false)
  // no-op transaction does not commit
  const before = backend.commits
  await store.transact((tx) => { tx.getEvent('a') })
  assert.equal(backend.commits, before)
  // identical putEvent is not a change
  await store.transact((tx) => { tx.putEvent(ev('a')) })
  assert.equal(backend.commits, before)
  // explicit bump
  await store.transact((tx) => tx.bumpRev())
  assert.equal(store.getState().rev, 2)
})

test('memory store: thrown body and failed commit leave memory unchanged', async () => {
  const backend = createMemoryBackend()
  const store = createStore({ backend, now: () => T0 })
  await store.load()
  await assert.rejects(store.transact((tx) => { tx.putEvent(ev('a')); throw new Error('nope') }), /nope/)
  assert.equal(store.getEvent('a'), undefined)
  backend.failCommits = 1
  await assert.rejects(store.transact((tx) => { tx.putEvent(ev('b')) }), (e) => e instanceof StoreError && e.code === 'write-failed')
  assert.equal(store.getEvent('b'), undefined)
  assert.equal(store.getState().rev, 0)
  // queue keeps working after a failure
  await store.transact((tx) => { tx.putEvent(ev('c')) })
  assert.ok(store.getEvent('c'))
})

test('memory store: gaps are independent records with transaction and store reads', async () => {
  const backend = createMemoryBackend()
  const store = createStore({ backend, now: () => T0 })
  await store.load()
  assert.deepEqual(store.listGaps(), [])
  await store.transact((tx) => {
    tx.putGap(gap('g1'))
    assert.equal(tx.getGap('g1').status, 'open')
    assert.deepEqual(tx.gaps().map((g) => g.id), ['g1'])
  })
  assert.equal(store.getState().rev, 0, 'gap changes do not bump rev by default')
  assert.equal(store.getGap('g1').what, 'a source this machine cannot read')
  await store.transact((tx) => tx.putGap({ ...tx.getGap('g1'), status: 'offered', offeredAt: T0 }))
  assert.equal(store.listGaps()[0].status, 'offered')
  await store.transact((tx) => { tx.putGap({ ...tx.getGap('g1'), status: 'accepted' }); tx.bumpRev() })
  assert.equal(store.getState().rev, 1, 'callers can explicitly bump rev for visible gap changes')
  backend.failCommits = 1
  await assert.rejects(store.transact((tx) => tx.putGap(gap('g2'))), /simulated commit failure/)
  assert.equal(store.getGap('g2'), undefined)
})

test('transactions are serialized', async () => {
  const store = createStore({ backend: createMemoryBackend(), now: () => T0 })
  await store.load()
  await Promise.all(Array.from({ length: 20 }, (_, i) => store.transact(async (tx) => {
    const n = tx.state.notes.length
    await new Promise((r) => setTimeout(r, 1))
    tx.state.notes = 'x'.repeat(n + 1)
    tx.log({ target: 'config', targetId: 'n', action: 'update', summary: String(i) })
  })))
  assert.equal(store.getState().notes.length, 20)
  const log = store.listLog({ limit: 3 })
  assert.equal(log.total, 20)
  assert.deepEqual(log.items.map((e) => e.summary), ['19', '18', '17'])
})

test('json store: persists, reloads, buckets by month, logs, removes deleted', async (t) => {
  const dir = await tmp(t)
  const s1 = createStore({ backend: createJsonFileBackend({ dir }), now: () => T0 })
  await s1.load()
  assert.equal(s1.failure, null)
  await s1.transact((tx) => {
    tx.putEvent(ev('a'))
    tx.putEvent(ev('old', { createdAt: Date.UTC(2026, 0, 3), status: 'skipped', statusAt: T0 }))
    tx.state.lists.global.push('a')
    tx.putChannel({ id: 'ch_1', name: 'x' })
    tx.setConfig({ maxItems: 2 })
    tx.log({ actor: 'ui', target: 'channel', targetId: 'ch_1', action: 'create', summary: 's' })
  })
  await s1.close()
  const files = (await readdir(join(dir, 'events'))).sort()
  assert.deepEqual(files, ['2026-01.json', `${monthBucket(T0)}.json`])
  const meta = JSON.parse(await readFile(join(dir, 'meta.json'), 'utf8'))
  assert.equal(meta.version, STORE_VERSION)

  const s2 = createStore({ backend: createJsonFileBackend({ dir }), now: () => T0 })
  await s2.load()
  assert.equal(s2.failure, null)
  assert.deepEqual(s2.getState().lists.global, ['a'])
  assert.equal(s2.getEvent('old').status, 'skipped')
  assert.equal(s2.getChannel('ch_1').name, 'x')
  assert.equal(s2.getConfigRaw().maxItems, 2)
  assert.equal(s2.listLog().total, 1)
  assert.equal(s2.getState().rev, 1)

  // modifying a recent event leaves the old bucket untouched
  const oldText = await readFile(join(dir, 'events', '2026-01.json'), 'utf8')
  await s2.transact((tx) => { tx.putEvent({ ...tx.getEvent('a'), title: 'renamed' }) })
  assert.equal(await readFile(join(dir, 'events', '2026-01.json'), 'utf8'), oldText)
  await s2.transact((tx) => { tx.deleteEvent('old'); tx.deleteChannel('ch_1') })
  assert.ok(!(await readdir(join(dir, 'events'))).includes('2026-01.json'))
  assert.deepEqual(await readdir(join(dir, 'channels')), [])
  await s2.close()
  const s3 = createStore({ backend: createJsonFileBackend({ dir }) })
  await s3.load()
  assert.equal(s3.getEvent('a').title, 'renamed')
  assert.equal(s3.getEvent('old'), undefined)
  // no temp files left behind
  assert.ok(!(await readdir(dir)).some((n) => n.includes('.tmp-')))
})

test('json store: gaps persist independently and absent gaps upgrade to empty', async (t) => {
  const dir = await tmp(t)
  const s1 = createStore({ backend: createJsonFileBackend({ dir }), now: () => T0 })
  await s1.load()
  await s1.transact((tx) => tx.putGap(gap('g1', { offer: { title: 'Source', detail: 'Details', prompt: 'Check the source' } })))
  await s1.close()
  const s2 = createStore({ backend: createJsonFileBackend({ dir }), now: () => T0 })
  await s2.load()
  assert.equal(s2.failure, null)
  assert.deepEqual(s2.listGaps(), [gap('g1', { offer: { title: 'Source', detail: 'Details', prompt: 'Check the source' } })])
  await s2.close()

  const oldDir = await tmp(t)
  const old = createStore({ backend: createJsonFileBackend({ dir: oldDir }), now: () => T0 })
  await old.load()
  await old.close()
  assert.deepEqual((await readdir(oldDir)).filter((name) => name === 'gaps.json'), [])
  const upgraded = createStore({ backend: createJsonFileBackend({ dir: oldDir }), now: () => T0 })
  await upgraded.load()
  assert.equal(upgraded.failure, null)
  assert.deepEqual(upgraded.listGaps(), [])
})

test('json store: corrupt file is preserved and store goes read-only', async (t) => {
  const dir = await tmp(t)
  const s1 = createStore({ backend: createJsonFileBackend({ dir }), now: () => T0 })
  await s1.load()
  await s1.transact((tx) => { tx.putEvent(ev('a')); tx.state.lists.global.push('a') })
  await s1.close()
  const bucket = join(dir, 'events', `${monthBucket(T0)}.json`)
  await writeFile(bucket, '[{"id":"a", truncated')
  const s2 = createStore({ backend: createJsonFileBackend({ dir, now: () => 42 }), now: () => T0 })
  await s2.load()
  assert.ok(s2.failure)
  assert.equal(s2.failure.code, 'store-failed')
  assert.match(s2.failure.message, /events/)
  const names = await readdir(join(dir, 'events'))
  assert.ok(names.includes(`${monthBucket(T0)}.json.corrupt-42`))
  assert.equal(await readFile(bucket, 'utf8'), '[{"id":"a", truncated', 'original kept in place')
  await assert.rejects(s2.transact((tx) => { tx.state.notes = 'x' }), (e) => e instanceof StoreError && e.code === 'store-failed')
  // the dangling list id is dropped in memory only
  assert.deepEqual(s2.getState().lists.global, [])
})

test('json store: malformed records, bad state and future versions fail safely', async (t) => {
  const dir = await tmp(t)
  const s = createStore({ backend: createJsonFileBackend({ dir }) })
  await s.load()
  await s.close()
  await writeFile(join(dir, 'state.json'), '[]')
  const s2 = createStore({ backend: createJsonFileBackend({ dir }) })
  await s2.load()
  assert.match(s2.failure.message, /state must be an object/)

  const dir2 = await tmp(t)
  await writeFile(join(dir2, 'meta.json'), JSON.stringify({ format: 'dsh-task-discovery-store', version: STORE_VERSION + 1 }))
  const s3 = createStore({ backend: createJsonFileBackend({ dir: dir2 }) })
  await s3.load()
  assert.match(s3.failure.message, /newer than supported/)

  const dir3 = await tmp(t)
  const s4 = createStore({ backend: createJsonFileBackend({ dir: dir3 }) })
  await s4.load()
  await s4.close()
  await writeFile(join(dir3, 'events', '2026-11.json'), JSON.stringify([{ id: 'x', status: 'weird' }]))
  const s5 = createStore({ backend: createJsonFileBackend({ dir: dir3 }) })
  await s5.load()
  assert.match(s5.failure.message, /malformed event/)
})

test('json store: torn log line and stale temp files are tolerated', async (t) => {
  const dir = await tmp(t)
  const s = createStore({ backend: createJsonFileBackend({ dir }), now: () => T0 })
  await s.load()
  await s.transact((tx) => tx.log({ target: 'config', targetId: 'c', action: 'update' }))
  await s.close()
  const logFile = join(dir, 'log', `${monthBucket(T0)}.jsonl`)
  await writeFile(logFile, (await readFile(logFile, 'utf8')) + '{"at":1,"act')
  await writeFile(join(dir, 'state.json.tmp-1-abc'), 'partial')
  const s2 = createStore({ backend: createJsonFileBackend({ dir }) })
  await s2.load()
  assert.equal(s2.failure, null)
  assert.equal(s2.listLog().total, 1)
  assert.ok(!(await readdir(dir)).includes('state.json.tmp-1-abc'))
})

test('load repairs lists: dangling ids dropped, unlisted actives relisted up to cap', async () => {
  const backend = createMemoryBackend({
    state: { lists: { global: ['gone', 'a'], workspaces: {} }, rev: 7 },
    config: { listCap: 2 },
    events: [ev('a'), ev('b', { createdAt: T0 + 1 }), ev('c'), ev('s', { status: 'clicked', statusAt: T0 })],
  })
  const store = createStore({ backend, now: () => T0 })
  await store.load()
  assert.equal(store.getState().rev, 7)
  const global = store.getState().lists.global
  assert.equal(global.length, 2)
  assert.ok(!global.includes('gone'), 'dangling id dropped')
  assert.equal(global[0], 'a')
})

test('config service over the store: get, update, validation, subscribe, log', async () => {
  const store = createStore({ backend: createMemoryBackend({ config: { maxItems: 99, bogus: true } }), now: () => T0 })
  await store.load()
  const warnings = []
  const config = createConfigService({ backend: storeConfigBackend(store), logger: { warn: (m) => warnings.push(m) } })
  assert.equal(config.get().maxItems, DEFAULT_CONFIG.maxItems, 'invalid stored value falls back to default')
  assert.equal(warnings.length, 1)
  const seen = []
  config.subscribe((c, changed) => seen.push(changed))
  const r = await config.update({ maxItems: 2, mainModel: { provider: 'p', model: 'm' } }, { actor: 'main-agent', turnSource: 'user' })
  assert.equal(r.config.maxItems, 2)
  assert.deepEqual(seen.at(-1).sort(), ['mainModel', 'maxItems'])
  assert.equal(store.getState().rev, 1, 'config change bumps rev')
  const log = store.listLog().items[0]
  assert.equal(log.actor, 'main-agent')
  assert.equal(log.turnSource, 'user')
  assert.equal(log.target, 'config')
  await assert.rejects(config.update({ maxItems: 0 }), (e) => e instanceof ConfigValidationError && e.errors[0].key === 'maxItems')
  assert.equal(config.get().maxItems, 2)
  const commitsBefore = store.listLog().total
  await config.update({ maxItems: 2 })
  assert.equal(store.listLog().total, commitsBefore, 'no-op update writes nothing')
})

test('silent transactions do not bump rev or signal a rev change', async () => {
  const store = createStore({ backend: createMemoryBackend({ events: [ev('a')] }), now: () => T0 })
  await store.load()
  const changes = []
  store.subscribe((c) => changes.push(c))
  const n = await ops.recordShownOp(store, { ids: ['a', 'missing'], tz: 0, now: T0 })
  assert.equal(n, 1)
  assert.equal(store.getEvent('a').shownDays, 1)
  assert.equal(store.getState().rev, 0)
  assert.equal(changes.length, 1)
  assert.equal(changes[0].revChanged, false)
  assert.equal(await ops.recordShownOp(store, { ids: ['a'], tz: 0, now: T0 + 1000 }), 0, 'same day: no transaction')
  assert.equal(changes.length, 1)
})

test('load fills missing state keys with defaults', async () => {
  const backend = createMemoryBackend({
    state: { lists: { global: ['a'], workspaces: {} } },
    events: [ev('a')],
  })
  const store = createStore({ backend })
  await store.load()
  assert.deepEqual(store.getState().feedbackQueue, [])
  assert.equal(store.getState().mainLastWakeAt, null)
})

test('a fresh install has a scriptable machine channel that can be disabled but not deleted', async () => {
  const store = createStore({ backend: createMemoryBackend(), now: () => T0 })
  await store.load()
  await ops.ensureBuiltinChannelsOp(store)
  const machine = store.getChannel('machine')
  assert.equal(machine.builtin, 'machine')
  assert.equal(machine.enabled, true)
  assert.deepEqual(machine.scripts, [])
  assert.equal((await ops.deleteChannelOp(store, { id: 'machine' })).code, 'builtin-channel')
  const body = { enabled: false, scripts: [{ argv: ['node', 'probe.js'], mode: 'json' }] }
  const result = await ops.updateChannelOp(store, { id: 'machine', body })
  assert.ok(result.ok)
  assert.equal(result.channel.enabled, false)
  assert.equal(result.channel.scripts.length, 1)
})

test('upgrade adds machine without resetting the conversation channel', async () => {
  const store = createStore({ backend: createMemoryBackend(), now: () => T0 })
  await store.load()
  const old = { ...builtinConversationChannel(T0 - 1), name: 'My chats', enabled: false }
  await store.transact(tx => tx.putChannel(old))
  assert.equal(await ops.ensureBuiltinChannelsOp(store), true)
  assert.deepEqual(store.getChannel('conversation'), old)
  assert.equal(store.getChannel('machine').builtin, 'machine')
  assert.equal(await ops.ensureBuiltinChannelsOp(store), false)
})

test('ops: create/update by anchor, feedback, workspace removal, purge, builtin channel', async () => {
  const store = createStore({ backend: createMemoryBackend(), now: () => T0 })
  await store.load()
  assert.equal(await ops.ensureBuiltinChannelsOp(store), true)
  assert.equal(await ops.ensureBuiltinChannelsOp(store), false)
  await ops.syncWorkspacesOp(store, { workspaces: [{ id: 'w1' }] })
  const cfg = { listCap: 1 }
  const e1 = await ops.createEventOp(store, { input: { title: 'one', prompt: 'p', channelId: 'c', anchor: { externalId: 'x' } }, scope: 'global', config: cfg })
  assert.ok(e1.ok && !e1.updated)
  assert.deepEqual(e1.relatedTombstones, [])
  const again = await ops.createEventOp(store, { input: { title: 'one v2', prompt: 'p', channelId: 'c', anchor: { externalId: 'x' } }, scope: 'global', config: cfg })
  assert.ok(again.ok && again.updated)
  assert.equal(again.event.id, e1.event.id)
  assert.equal(store.listLog().items[0].action, 'update')
  const full = await ops.createEventOp(store, { input: { title: 'two', prompt: 'p', channelId: 'c' }, scope: 'global', config: cfg })
  assert.equal(full.code, 'list-full')
  const e2 = await ops.createEventOp(store, { input: { title: 'two', prompt: 'p', channelId: 'c' }, scope: 'w1', config: cfg })
  assert.ok(e2.ok)

  const clicked = await ops.transitionEventOp(store, { id: e1.event.id, to: 'clicked', workspaceId: 'w1', actor: 'ui' })
  assert.ok(clicked.changed)
  assert.deepEqual(store.getState().feedbackQueue, [{ at: T0, kind: 'clicked', eventId: e1.event.id, title: 'one v2', scope: 'global', workspaceId: 'w1' }])
  const twice = await ops.transitionEventOp(store, { id: e1.event.id, to: 'skipped', actor: 'ui' })
  assert.ok(twice.ok && !twice.changed)
  assert.equal(store.getState().feedbackQueue.length, 1, 'no duplicate feedback')
  assert.equal(store.getEvent(e1.event.id).status, 'clicked')
  const revival = await ops.createEventOp(store, { input: { title: 'one again', prompt: 'p', channelId: 'c', anchor: { externalId: 'x' } }, scope: 'global', config: cfg })
  assert.ok(revival.ok && !revival.updated)
  assert.equal(revival.relatedTombstones[0].id, e1.event.id)

  await ops.syncWorkspacesOp(store, { workspaces: [] })
  assert.equal(store.getEvent(e2.event.id), undefined)
  assert.deepEqual(store.getState().lists.global, [revival.event.id], 'nothing migrated to global')

  const upd = await ops.updateEventOp(store, { id: revival.event.id, patch: { title: 'renamed' } })
  assert.equal(upd.event.title, 'renamed')
  const purged = await ops.purgeTombstonesOp(store, { before: T0 + 1, actor: 'ui' })
  assert.equal(purged.removed, 1)
  assert.deepEqual(store.getState().feedbackQueue, [])
  assert.equal(store.listEvents().length, 1)
})

test('旧关闭记录和到期墓碑从磁盘与待交付反馈同步删除，保留笔记与活动卡', async t => {
  const dir = await tmp(t)
  let now = T0
  const open = () => createStore({ backend: createJsonFileBackend({ dir }), now: () => now })
  const store = open()
  await store.load()
  await store.transact(tx => {
    tx.state.notes = 'kept'
    for (const id of ['legacy', 'link', 'click', 'skip', 'down', 'unseen', 'active']) {
      tx.putEvent(ev(id, id === 'active' ? {} : { status: id === 'click' ? 'clicked' : ['skip', 'down'].includes(id) ? 'skipped' : 'invalid', statusAt: T0,
        statusReason: id === 'down' ? 'not-interested' : null, linkClicked: id === 'legacy', linkOpenedAt: id === 'link' ? T0 : undefined }))
      tx.state.feedbackQueue.push({ eventId: id, kind: 'link_click' })
    }
  })
  await store.close()
  now += 14 * 86400000 - 1
  const again = open()
  await again.load()
  assert.equal(again.listEvents().length, 6)
  assert.equal(again.getEvent('unseen'), undefined)
  now++
  await again.transact(() => {})
  assert.deepEqual(again.listEvents().map(e => e.id), ['active'])
  await again.close()
  const last = open()
  await last.load()
  assert.equal(last.getState().notes, 'kept')
  assert.deepEqual(last.getState().feedbackQueue.map(f => f.eventId), ['active'])
  await last.close()
})

test('close refuses new transactions at once and waits for queued ones (nothing is written after it)', async () => {
  const store = createStore({ backend: createMemoryBackend() })
  await store.load()
  let release
  const slow = store.transact(async (tx) => {
    await new Promise((r) => { release = r })
    tx.state.notes = 'queued'
  })
  const closing = store.close()
  await assert.rejects(store.transact((tx) => { tx.state.notes = 'late' }), /closed/)
  release()
  await slow
  await closing
  assert.equal(store.getState().notes, 'queued')
})
