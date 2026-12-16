import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStore, createMemoryBackend, createJsonFileBackend, StoreError } from '../host/store.js'
import * as ops from '../host/ops.js'
import { LEAD_OPEN_MAX, LEAD_CLOSED_KEEP } from '../host/core/leads.js'

const T0 = Date.UTC(2026, 11, 16, 9)
const input = (over = {}) => ({ question: 'Does the open request follow the rule changed last week?', why: 'the rule changed', where: 'handbook, mail thread', notBefore: null, from: { kind: 'channel', channelId: 'ch_a' }, ...over })
let seq = 0
const newId = (p) => `${p}_${String(++seq).padStart(12, '0')}`

function lead(id, over = {}) {
  return { id, question: `q ${id}`, why: '', where: '', notBefore: null, from: { kind: 'main' }, createdAt: T0, status: 'open', statusAt: T0, outcome: null, conclusion: null, eventId: null, ...over }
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
  assert.deepEqual(r.lead, { id: r.lead.id, ...input(), createdAt: T0, status: 'open', statusAt: T0, outcome: null, conclusion: null, eventId: null })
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

test('addLeadOp: the 31st open lead is refused with the open leads; room comes back when one is closed', async () => {
  const { store } = await memStore()
  const ids = []
  for (let i = 0; i < LEAD_OPEN_MAX; i++) ids.push((await ops.addLeadOp(store, { input: input({ question: `q${i}` }), newId })).lead.id)
  const logs = store.listLog().total
  const full = await ops.addLeadOp(store, { input: input({ question: 'one more' }), newId })
  assert.deepEqual([full.ok, full.code], [false, 'list-full'])
  assert.deepEqual(full.list.map((l) => l.id), ids)
  assert.equal(store.listLog().total, logs, 'a refusal writes nothing')
  await ops.closeLeadOp(store, { id: ids[2], outcome: 'dropped', conclusion: 'not worth it' })
  assert.ok((await ops.addLeadOp(store, { input: input({ question: 'fits' }), newId })).ok)
  assert.equal((await ops.addLeadOp(store, { input: input({ question: 'no' }), newId })).code, 'list-full')
})

test('concurrent adds are serialized: exactly 30 get in', async () => {
  const { store } = await memStore()
  const rs = await Promise.all(Array.from({ length: 35 }, (_, i) => ops.addLeadOp(store, { input: input({ question: `q${i}` }), newId })))
  assert.equal(rs.filter((r) => r.ok).length, LEAD_OPEN_MAX)
  assert.equal(rs.filter((r) => r.code === 'list-full').length, 5)
})

test('closeLeadOp: closes with outcome and conclusion, logs it, refuses the rest; rev is not bumped', async () => {
  let clock = T0
  const store = createStore({ backend: createMemoryBackend(), now: () => clock })
  await store.load()
  const { lead: a } = await ops.addLeadOp(store, { input: input(), newId })
  assert.deepEqual(await ops.closeLeadOp(store, { id: 'ld_missing', outcome: 'nothing', conclusion: 'c' }), { ok: false, code: 'not-found' })
  const noConclusion = await ops.closeLeadOp(store, { id: a.id, outcome: 'nothing' })
  assert.deepEqual([noConclusion.ok, noConclusion.code], [false, 'invalid-input'])
  assert.equal(store.getLead(a.id).status, 'open', 'refusals change nothing')
  clock = T0 + 1000
  const r = await ops.closeLeadOp(store, { id: a.id, outcome: 'noted', conclusion: 'it does; kept in the notes', actor: 'main-agent', turnSource: 'review' })
  assert.deepEqual([r.ok, r.lead.status, r.lead.statusAt, r.lead.outcome, r.lead.conclusion], [true, 'closed', clock, 'noted', 'it does; kept in the notes'])
  const log = store.listLog().items[0]
  assert.deepEqual([log.target, log.targetId, log.action, log.actor, log.turnSource], ['lead', a.id, 'close', 'main-agent', 'review'])
  assert.match(log.summary, /^noted: /)
  assert.deepEqual(await ops.closeLeadOp(store, { id: a.id, outcome: 'told', conclusion: 'c' }), { ok: false, code: 'not-open' })
  assert.equal(store.getState().rev, 0)
})

test('closed leads: only the newest 200 by statusAt stay; the cut happens in the write that closes one', async () => {
  const old = Array.from({ length: LEAD_CLOSED_KEEP }, (_, i) => lead(`d${i}`, { status: 'closed', outcome: 'nothing', conclusion: 'r', statusAt: T0 - 100_000 + i }))
  const { store } = await memStore({ leads: [lead('open1'), ...old] })
  const changes = []
  store.subscribe((c) => changes.push(c))
  assert.ok((await ops.closeLeadOp(store, { id: 'open1', outcome: 'dropped', conclusion: 'c' })).ok)
  const ids = store.listLeads().map((l) => l.id)
  assert.equal(ids.length, LEAD_CLOSED_KEEP)
  assert.ok(!ids.includes('d0') && ids.includes('open1'))
  assert.deepEqual(changes.at(-1).leads.sort(), ['d0', 'open1'], 'the cut lead is reported too')
})

test('setLeadEventOp: needs an existing event; any status can get one', async () => {
  const { store } = await memStore({ events: [ev('ev_1')], leads: [lead('a', { status: 'closed', outcome: 'told', conclusion: 'r' })] })
  assert.deepEqual(await ops.setLeadEventOp(store, { id: 'nope', eventId: 'ev_1' }), { ok: false, code: 'not-found' })
  const missing = await ops.setLeadEventOp(store, { id: 'a', eventId: 'ev_x' })
  assert.deepEqual([missing.ok, missing.code], [false, 'not-found'])
  assert.match(missing.message, /ev_x/)
  assert.equal((await ops.setLeadEventOp(store, { id: 'a', eventId: '' })).code, 'invalid-input')
  assert.equal(store.getLead('a').eventId, null)
  const r = await ops.setLeadEventOp(store, { id: 'a', eventId: 'ev_1', actor: 'main-agent' })
  assert.ok(r.ok)
  assert.equal(store.getLead('a').eventId, 'ev_1')
  assert.deepEqual([store.getLead('a').status, store.getLead('a').conclusion], ['closed', 'r'])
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
  await assert.rejects(ops.closeLeadOp(store, { id, outcome: 'nothing', conclusion: 'c' }), /write failed/)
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

test('json store: leads live in leads.json, reload with the store, and are not part of state.json', async (t) => {
  const dir = await tmp(t)
  const s1 = createStore({ backend: createJsonFileBackend({ dir }), now: () => T0 })
  await s1.load()
  assert.ok(!(await readdir(dir)).includes('leads.json'), 'nothing written until there is a lead')
  const a = (await ops.addLeadOp(s1, { input: input(), newId })).lead
  const b = (await ops.addLeadOp(s1, { input: input({ question: 'second' }), newId })).lead
  await ops.closeLeadOp(s1, { id: a.id, outcome: 'nothing', conclusion: 'nothing to it' })
  await s1.close()
  assert.ok((await readdir(dir)).includes('leads.json'))
  assert.ok(!(await readdir(dir)).some((n) => n.includes('.tmp-')))
  assert.ok(!(await readdir(dir)).includes('state.json'), 'lead changes write leads.json and the log, not state.json')
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'leads.json'), 'utf8')).map((l) => l.id), [a.id, b.id])

  // restart: the pool and its conclusions come back as they were; the log survives
  const s2 = createStore({ backend: createJsonFileBackend({ dir }), now: () => T0 + 7 })
  await s2.load()
  assert.equal(s2.failure, null)
  assert.deepEqual(s2.listLeads().map((l) => [l.id, l.status, l.conclusion]), [[a.id, 'closed', 'nothing to it'], [b.id, 'open', null]])
  assert.equal(s2.listLog().items.filter((e) => e.target === 'lead').length, 3)
  await ops.closeLeadOp(s2, { id: b.id, outcome: 'dropped', conclusion: 'c' })
  await s2.close()
  const onDisk = JSON.parse(await readFile(join(dir, 'leads.json'), 'utf8'))
  assert.deepEqual(onDisk.map((l) => l.status), ['closed', 'closed'])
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
