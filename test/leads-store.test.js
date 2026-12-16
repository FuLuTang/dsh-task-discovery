import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStore, createMemoryBackend, createJsonFileBackend, StoreError } from '../host/store.js'
import * as ops from '../host/ops.js'
import { LEAD_ACTIVE_MAX, LEAD_DONE_KEEP } from '../host/core/leads.js'

const T0 = Date.UTC(2026, 11, 16, 9)
const input = (over = {}) => ({ question: 'Does repo A call the API that repo B removed?', why: 'B dropped it', materials: '~/a, ~/b', from: { kind: 'channel', channelId: 'ch_a' }, ...over })
let seq = 0
const newId = (p) => `${p}_${String(++seq).padStart(12, '0')}`

function lead(id, over = {}) {
  return { id, question: `q ${id}`, why: '', materials: '', from: { kind: 'main' }, createdAt: T0, status: 'open', statusAt: T0, result: null, eventId: null, checks: 0, ...over }
}
const ev = (id) => ({
  id, title: id, prompt: 'p', channelId: 'ch', icon: null, anchor: null,
  createdAt: T0, verifiedAt: T0, firstShownAt: null, lastShownAt: null, shownDays: 0, status: 'active', statusReason: null, statusAt: null,
})

async function memStore(initial = {}) {
  const backend = createMemoryBackend(initial)
  const store = createStore({ backend, now: () => T0 })
  await store.load()
  return { store, backend }
}

async function tmp(t) {
  const dir = await mkdtemp(join(tmpdir(), 'td-leads-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('addLeadOp: stored open, logged with target lead, readable by id and list; rev is not bumped', async () => {
  const { store } = await memStore()
  const changes = []
  store.subscribe((c) => changes.push(c))
  assert.deepEqual(store.listLeads(), [])
  const r = await ops.addLeadOp(store, { input: input(), newId, actor: 'main-agent', turnSource: 'discovery' })
  assert.ok(r.ok)
  assert.match(r.lead.id, /^ld_[0-9]{12}$/)
  assert.deepEqual(r.lead, { id: r.lead.id, ...input(), createdAt: T0, status: 'open', statusAt: T0, result: null, eventId: null, checks: 0 })
  assert.deepEqual(store.getLead(r.lead.id), r.lead)
  assert.deepEqual(store.listLeads(), [r.lead])
  assert.ok(Object.isFrozen(store.getLead(r.lead.id)))
  assert.equal(store.getLead('nope'), undefined)
  const log = store.listLog().items[0]
  assert.deepEqual([log.actor, log.turnSource, log.target, log.targetId, log.action, log.summary], ['main-agent', 'discovery', 'lead', r.lead.id, 'create', input().question])
  assert.equal(store.getState().rev, 0, 'leads are not shown anywhere')
  assert.equal(changes.length, 1)
  assert.deepEqual([changes[0].revChanged, changes[0].leads, changes[0].events], [false, [r.lead.id], []])
  // the default id source also gives ld_ + 12 characters
  const r2 = await ops.addLeadOp(store, { input: input() })
  assert.match(r2.lead.id, /^ld_[0-9a-z]{12}$/)
  // bad input is returned, not written
  const bad = await ops.addLeadOp(store, { input: input({ question: ' ' }) })
  assert.deepEqual([bad.ok, bad.code], [false, 'invalid-input'])
  assert.equal(store.listLeads().length, 2)
})

test('addLeadOp: the 31st active lead is refused with the open leads; room comes back when one leaves', async () => {
  const { store } = await memStore()
  const ids = []
  for (let i = 0; i < LEAD_ACTIVE_MAX; i++) ids.push((await ops.addLeadOp(store, { input: input({ question: `q${i}` }), newId })).lead.id)
  // two of them are being checked: they still count but are not offered
  await ops.transitionLeadOp(store, { id: ids[0], to: 'checking' })
  await ops.transitionLeadOp(store, { id: ids[1], to: 'checking' })
  const logs = store.listLog().total
  const full = await ops.addLeadOp(store, { input: input({ question: 'one more' }), newId })
  assert.deepEqual([full.ok, full.code], [false, 'list-full'])
  assert.deepEqual(full.list.map((l) => l.id), ids.slice(2))
  assert.equal(full.list[0].question, 'q2')
  assert.equal(store.listLeads().length, LEAD_ACTIVE_MAX)
  assert.equal(store.listLog().total, logs, 'a refusal writes nothing')
  // dropping one frees a place; finishing a check frees one too
  await ops.transitionLeadOp(store, { id: ids[2], to: 'dropped' })
  assert.ok((await ops.addLeadOp(store, { input: input({ question: 'fits' }), newId })).ok)
  assert.equal((await ops.addLeadOp(store, { input: input({ question: 'no' }), newId })).code, 'list-full')
  assert.ok((await ops.transitionLeadOp(store, { id: ids[0], to: 'nothing', result: 'nothing there' })).ok)
  assert.ok((await ops.addLeadOp(store, { input: input({ question: 'fits again' }), newId })).ok)
})

test('concurrent adds are serialized: exactly 30 get in', async () => {
  const { store } = await memStore()
  const rs = await Promise.all(Array.from({ length: 35 }, (_, i) => ops.addLeadOp(store, { input: input({ question: `q${i}` }), newId })))
  assert.equal(rs.filter((r) => r.ok).length, LEAD_ACTIVE_MAX)
  assert.equal(rs.filter((r) => r.code === 'list-full').length, 5)
  assert.equal(store.listLeads().length, LEAD_ACTIVE_MAX)
})

test('transitionLeadOp: walks the state machine, logs each move, refuses the rest', async () => {
  let clock = T0
  const store = createStore({ backend: createMemoryBackend(), now: () => clock })
  await store.load()
  const { lead: a } = await ops.addLeadOp(store, { input: input(), newId })
  assert.deepEqual(await ops.transitionLeadOp(store, { id: 'ld_missing', to: 'checking' }), { ok: false, code: 'not-found' })

  clock = T0 + 1000
  const started = await ops.transitionLeadOp(store, { id: a.id, to: 'checking', actor: 'main-agent', turnSource: 'schedule' })
  assert.deepEqual([started.ok, started.lead.status, started.lead.statusAt, started.lead.checks], [true, 'checking', clock, 0])
  assert.equal(store.getLead(a.id).status, 'checking')
  const log = store.listLog().items[0]
  assert.deepEqual([log.target, log.targetId, log.action, log.actor, log.turnSource], ['lead', a.id, 'update', 'main-agent', 'schedule'])
  assert.match(log.summary, /^open -> checking: /)

  // illegal: from checking you cannot drop; found without a result is not accepted
  const illegal = await ops.transitionLeadOp(store, { id: a.id, to: 'dropped' })
  assert.deepEqual(illegal, { ok: false, code: 'invalid-transition', status: 'checking' })
  const noResult = await ops.transitionLeadOp(store, { id: a.id, to: 'found' })
  assert.deepEqual([noResult.ok, noResult.code], [false, 'invalid-input'])
  assert.equal(store.getLead(a.id).status, 'checking', 'refusals change nothing')

  clock = T0 + 2000
  const nothing = await ops.transitionLeadOp(store, { id: a.id, to: 'nothing', result: 'no call found' })
  assert.deepEqual([nothing.lead.status, nothing.lead.result, nothing.lead.checks], ['nothing', 'no call found', 1])
  await ops.transitionLeadOp(store, { id: a.id, to: 'open' })
  await ops.transitionLeadOp(store, { id: a.id, to: 'checking' })
  const found = await ops.transitionLeadOp(store, { id: a.id, to: 'found', result: 'api.js:12 calls it' })
  assert.deepEqual([found.lead.status, found.lead.result, found.lead.checks], ['found', 'api.js:12 calls it', 2])
  // final
  assert.deepEqual(await ops.transitionLeadOp(store, { id: a.id, to: 'open' }), { ok: false, code: 'invalid-transition', status: 'found' })
  assert.equal(store.getState().rev, 0)
})

test('transitionLeadOp: a long result is cut and marked in the stored lead', async () => {
  const { store } = await memStore({ leads: [lead('a')] })
  await ops.transitionLeadOp(store, { id: 'a', to: 'checking' })
  const r = await ops.transitionLeadOp(store, { id: 'a', to: 'found', result: 'x'.repeat(5000) })
  assert.ok(r.ok)
  assert.ok(store.getLead('a').result.length < 5000)
  assert.ok(store.getLead('a').result.startsWith('x'.repeat(4000)))
  assert.match(store.getLead('a').result, /truncated: 1000 more characters/)
})

test('done leads: only the newest 200 by statusAt stay; the cut happens in the write that adds one', async () => {
  const old = Array.from({ length: LEAD_DONE_KEEP }, (_, i) => lead(`d${i}`, { status: 'found', result: 'r', statusAt: T0 - 100_000 + i }))
  const { store } = await memStore({ leads: [lead('open1'), ...old] })
  assert.equal(store.listLeads().length, LEAD_DONE_KEEP + 1, 'a pool that is full of done leads loads as it is')
  const changes = []
  store.subscribe((c) => changes.push(c))
  const r = await ops.transitionLeadOp(store, { id: 'open1', to: 'dropped' })
  assert.ok(r.ok)
  const ids = store.listLeads().map((l) => l.id)
  assert.equal(ids.length, LEAD_DONE_KEEP)
  assert.ok(!ids.includes('d0'), 'the oldest done lead is gone')
  assert.ok(ids.includes('d1') && ids.includes('open1'))
  assert.deepEqual(changes.at(-1).leads.sort(), ['d0', 'open1'], 'the cut lead is reported too')
  assert.equal(store.getLead('d0'), undefined)
  // nothing counts as done for the keep limit as well
  await ops.addLeadOp(store, { input: input(), newId })
  const added = store.listLeads().at(-1)
  await ops.transitionLeadOp(store, { id: added.id, to: 'checking' })
  await ops.transitionLeadOp(store, { id: added.id, to: 'nothing', result: 'none' })
  assert.equal(store.listLeads().length, LEAD_DONE_KEEP, 'one more done lead, the oldest one left')
  assert.equal(store.getLead('d1'), undefined)
  assert.ok(store.getLead(added.id))
})

test('setLeadEventOp: needs an existing event; any status can get one', async () => {
  const { store } = await memStore({ events: [ev('ev_1')], leads: [lead('a', { status: 'found', result: 'r', checks: 1 })] })
  assert.deepEqual(await ops.setLeadEventOp(store, { id: 'nope', eventId: 'ev_1' }), { ok: false, code: 'not-found' })
  const missing = await ops.setLeadEventOp(store, { id: 'a', eventId: 'ev_x' })
  assert.deepEqual([missing.ok, missing.code], [false, 'not-found'])
  assert.match(missing.message, /ev_x/)
  assert.equal((await ops.setLeadEventOp(store, { id: 'a', eventId: '' })).code, 'invalid-input')
  assert.equal(store.getLead('a').eventId, null)
  const r = await ops.setLeadEventOp(store, { id: 'a', eventId: 'ev_1', actor: 'main-agent' })
  assert.ok(r.ok)
  assert.equal(store.getLead('a').eventId, 'ev_1')
  assert.deepEqual([store.getLead('a').status, store.getLead('a').result, store.getLead('a').checks], ['found', 'r', 1])
  assert.equal(store.listLog().items[0].target, 'lead')
})

test('a failed write leaves the pool unchanged; the queue keeps working', async () => {
  const { store, backend } = await memStore()
  backend.failCommits = 1
  await assert.rejects(ops.addLeadOp(store, { input: input(), newId }), (e) => e instanceof StoreError && e.code === 'write-failed')
  assert.deepEqual(store.listLeads(), [])
  assert.ok((await ops.addLeadOp(store, { input: input(), newId })).ok)
  assert.equal(backend.data.leads.length, 1)
  const id = store.listLeads()[0].id
  backend.failCommits = 1
  await assert.rejects(ops.transitionLeadOp(store, { id, to: 'checking' }), /write failed/)
  assert.equal(store.getLead(id).status, 'open')
})

test('transactions: reads see their own lead writes, a body that throws changes nothing, a no-op writes nothing', async () => {
  const { store, backend } = await memStore({ leads: [lead('a')] })
  await assert.rejects(store.transact((tx) => { tx.setLeads([...tx.leads(), lead('b')]); throw new Error('nope') }), /nope/)
  assert.deepEqual(store.listLeads().map((l) => l.id), ['a'])
  await store.transact((tx) => {
    tx.setLeads([...tx.leads(), lead('b')])
    assert.deepEqual(tx.leads().map((l) => l.id), ['a', 'b'])
    const copy = tx.getLead('b')
    copy.question = 'changed'
    assert.equal(tx.getLead('b').question, 'q b', 'get returns a copy')
  })
  assert.equal(store.listLeads().length, 2)
  const commits = backend.commits
  await store.transact((tx) => { tx.setLeads([...tx.leads()]) })
  assert.equal(backend.commits, commits, 'same pool is not a change')
})

test('load: a lead left checking by an interrupted run goes back to open', async () => {
  const { store } = await memStore({ leads: [lead('a', { status: 'checking', statusAt: T0 - 5000 }), lead('b', { status: 'found', result: 'r', checks: 1 }), lead('c', { status: 'open' })] })
  assert.deepEqual(store.listLeads().map((l) => l.status), ['open', 'found', 'open'])
  assert.equal(store.getLead('a').statusAt, T0)
  assert.equal(store.getLead('a').checks, 0)
  // it can be taken again
  assert.ok((await ops.transitionLeadOp(store, { id: 'a', to: 'checking' })).ok)
})

test('json store: leads live in leads.json, reload with the store, and are not part of state.json', async (t) => {
  const dir = await tmp(t)
  const s1 = createStore({ backend: createJsonFileBackend({ dir }), now: () => T0 })
  await s1.load()
  assert.ok(!(await readdir(dir)).includes('leads.json'), 'nothing written until there is a lead')
  const a = (await ops.addLeadOp(s1, { input: input(), newId })).lead
  const b = (await ops.addLeadOp(s1, { input: input({ question: 'second' }), newId })).lead
  await ops.transitionLeadOp(s1, { id: a.id, to: 'checking' })
  await s1.close()
  assert.ok((await readdir(dir)).includes('leads.json'))
  assert.ok(!(await readdir(dir)).some((n) => n.includes('.tmp-')))
  assert.ok(!(await readdir(dir)).includes('state.json'), 'lead changes write leads.json and the log, not state.json')
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'leads.json'), 'utf8')).map((l) => l.id), [a.id, b.id])

  // restart: a was being checked and goes back to open; the log survives
  const s2 = createStore({ backend: createJsonFileBackend({ dir }), now: () => T0 + 7 })
  await s2.load()
  assert.equal(s2.failure, null)
  assert.deepEqual(s2.listLeads().map((l) => [l.id, l.status]), [[a.id, 'open'], [b.id, 'open']])
  assert.equal(s2.getLead(a.id).statusAt, T0 + 7)
  assert.equal(s2.listLog().items.filter((e) => e.target === 'lead').length, 3)
  // the next write persists the rollback and cuts nothing else
  await ops.transitionLeadOp(s2, { id: b.id, to: 'dropped' })
  await s2.close()
  const onDisk = JSON.parse(await readFile(join(dir, 'leads.json'), 'utf8'))
  assert.deepEqual(onDisk.map((l) => l.status), ['open', 'dropped'])
})

test('json store: an old data directory without leads.json is an empty pool; a bad leads.json is kept aside and the store goes read-only', async (t) => {
  const dir = await tmp(t)
  const s1 = createStore({ backend: createJsonFileBackend({ dir }), now: () => T0 })
  await s1.load()
  await s1.transact((tx) => { tx.state.notes = 'old data' })
  await s1.close()
  const s2 = createStore({ backend: createJsonFileBackend({ dir }), now: () => T0 })
  await s2.load()
  assert.equal(s2.failure, null)
  assert.deepEqual(s2.listLeads(), [])
  assert.equal(s2.getState().notes, 'old data')
  await s2.close()

  for (const [text, message] of [['[{"id":"ld_1", trunc', /leads\.json/], ['{"a":1}', /leads must be an array/], [JSON.stringify([{ id: 'x', status: 'weird' }]), /malformed lead/]]) {
    await writeFile(join(dir, 'leads.json'), text)
    const s = createStore({ backend: createJsonFileBackend({ dir, now: () => 42 }), now: () => T0 })
    await s.load()
    assert.ok(s.failure, text)
    assert.match(s.failure.message, message)
    assert.ok((await readdir(dir)).includes('leads.json.corrupt-42'))
    assert.equal(await readFile(join(dir, 'leads.json'), 'utf8'), text, 'original kept in place')
    await assert.rejects(ops.addLeadOp(s, { input: input() }), (e) => e instanceof StoreError && e.code === 'store-failed')
    assert.deepEqual(s.listLeads(), [])
  }
})
