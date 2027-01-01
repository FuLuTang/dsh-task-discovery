import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createConversationSource, toSimpleEvents, tailMessages, textOf, describeSession, lastEventTime } from '../host/conversation.js'
import { createStore, createMemoryBackend } from '../host/store.js'
import * as ops from '../host/ops.js'

const NOW = Date.UTC(2026, 11, 4, 12)
const MIN = 60_000

const user = (t, text) => ({ type: 'user/message', time: t, data: { source: { kind: 'user' }, content: [{ type: 'text', text }] } })
const injected = (t, text) => ({ type: 'user/message', time: t, data: { source: { kind: 'system' }, content: [{ type: 'text', text }] } })
const asst = (t, text) => ({ type: 'assistant/message', time: t, data: { message: { content: [{ type: 'text', text }] } } })
const ts = (t) => ({ type: 'turn/start', time: t, data: { turn: 1 } })
const te = (t, kind = 'completed') => ({ type: 'turn/end', time: t, data: { turn: 1, reason: { kind } } })

function fakeAdapter(init) {
  const a = {
    revisions: init.revisions, sessions: init.sessions, logs: init.logs, archived: init.archived ?? [], ws: init.ws ?? [], reads: [],
    async listRevisions() { return Object.entries(a.revisions).map(([id, revision]) => ({ id, revision })) },
    async listSessions() { return a.sessions },
    async readEvents(id) { a.reads.push(id); if (!a.logs[id]) throw new Error('gone'); return a.logs[id] },
    archivedIds: () => a.archived,
    workspaces: () => a.ws,
  }
  return a
}
const sess = (id, over = {}) => ({ id, updatedAt: NOW - 2 * 60 * MIN, running: false, blank: false, origin: null, parentSessionId: null, title: `T ${id}`, ...over })

async function setup(adapterInit, { clock = { t: NOW } } = {}) {
  const store = createStore({ backend: createMemoryBackend(), now: () => clock.t })
  await store.load()
  await ops.ensureBuiltinChannelsOp(store)
  await ops.syncWorkspacesOp(store, { workspaces: [{ id: 'w1' }, { id: 'wx' }] })
  await ops.updateWorkspaceOp(store, { id: 'wx', patch: { type: 'excluded' } })
  const adapter = fakeAdapter(adapterInit)
  const src = createConversationSource({ adapter, store, now: () => clock.t })
  return { store, adapter, src, clock }
}

test('pure helpers', () => {
  assert.equal(textOf([{ type: 'text', text: 'a' }, { type: 'image' }, { type: 'text', text: 'b' }]), 'ab')
  assert.equal(textOf('x'), 'x')
  assert.equal(textOf(null), '')
  const simple = toSimpleEvents([ts(1), user(1, 'hi'), injected(2, 'ctx'), asst(3, 'Shall I?'), te(4, 'interrupted')])
  assert.deepEqual(simple.map((e) => e.type), ['turn/start', 'user', 'assistant'], 'injected user messages and interrupted closers dropped')
  const tail = tailMessages(toSimpleEvents([user(1, 'a'), asst(2, 'b'), user(3, 'c'), asst(4, 'd'), asst(5, 'e')]), 1)
  assert.deepEqual(tail.map((m) => m.text), ['c', 'd', 'e'])
  assert.equal(tailMessages(toSimpleEvents([user(1, 'x'.repeat(10))]), 1, 4)[0].text, 'xxxx…')
  assert.equal(lastEventTime([{ time: 3 }, { time: 9 }, { time: 2 }]), 9)
  assert.match(describeSession({ id: 's', title: 'T', workspaceTitle: 'W', lastEventAt: NOW, signals: { unclosedTurn: true }, tail: [{ role: 'user', text: 'u' }] }), /never ended/)
})

test('detect: first run sets the watermark without backfill; later changes are read once', async () => {
  const init = {
    revisions: { s1: 'r1', s2: 'r1' },
    sessions: [sess('s1'), sess('s2')],
    logs: { s1: [ts(NOW - 90 * MIN), user(NOW - 90 * MIN, 'fix the build'), asst(NOW - 80 * MIN, 'Should I also bump deps?'), te(NOW - 80 * MIN)] },
    ws: [{ id: 'w1', title: 'Repo', sessionIds: ['s1'] }],
  }
  const { src, adapter, store } = await setup(init)
  assert.deepEqual(await src.detect(), [])
  assert.deepEqual(adapter.reads, [])
  assert.deepEqual(store.getChannel('conversation').progress.seen, { s1: 'r1', s2: 'r1' })
  assert.deepEqual(await src.detect(), [], 'unchanged revisions are not read')
  assert.deepEqual(adapter.reads, [])

  adapter.revisions.s1 = 'r2'
  const revBefore = store.getState().rev
  const items = await src.detect()
  assert.equal(store.getState().rev, revBefore, 'progress writes are silent')
  assert.equal(items.length, 1)
  assert.equal(items[0].externalId, 's1')
  assert.equal(items[0].scriptId, 'conversation')
  assert.equal(items[0].time, NOW - 80 * MIN)
  assert.match(items[0].text, /in workspace "Repo"/)
  assert.equal(store.getChannel('conversation').progress.seen.s1, 'r2')
  assert.ok(!('lastChangedWorkspaceIds' in store.getChannel('conversation').progress))
  assert.deepEqual(await src.detect(), [], 'read once per revision')
  assert.deepEqual(adapter.reads, ['s1'])
})

test('detect: exclusions, recent activity, vanished sessions and read limits', async () => {
  const old = NOW - 2 * 60 * MIN
  const quietLog = [user(old, 'x'), asst(old + 1, 'done.'), ts(old + 2)]
  const init = {
    revisions: { own: 'a', side: 'a', sub: 'a', child: 'a', exc: 'a', arch: 'a', run: 'a', recentHuman: 'a', recentTool: 'a', ok: 'a', blank: 'a', gone: 'a' },
    sessions: [
      sess('own'), sess('side', { origin: 'side' }), sess('sub', { origin: 'subagent' }), sess('child', { parentSessionId: 'p' }), sess('exc'), sess('arch'),
      sess('run', { running: true }), sess('recentHuman', { updatedAt: NOW - 10 * MIN }), sess('recentTool'), sess('ok'), sess('blank', { blank: true }),
    ],
    logs: { recentTool: [user(old, 'x'), asst(NOW - 5 * MIN, 'still working')], ok: quietLog },
    archived: ['arch'],
    ws: [{ id: 'wx', title: 'Plugin', sessionIds: ['exc'] }],
  }
  const { src, adapter, store } = await setup(init)
  await store.transact((tx) => { tx.state.mainSessionId = 'own' })
  await src.detect()
  for (const id of Object.keys(init.revisions)) adapter.revisions[id] = 'b'
  delete adapter.revisions.gone
  const items = await src.detect()
  assert.deepEqual(items.map((i) => i.externalId), ['ok'])
  assert.match(items[0].text, /a turn started but never ended/)
  assert.deepEqual(adapter.reads.sort(), ['ok', 'recentTool'], 'only quiet, eligible sessions are read')
  const seen = store.getChannel('conversation').progress.seen
  assert.equal(seen.ok, 'b')
  assert.equal(seen.recentTool, 'a', 'still-active session not advanced: re-checked next round')
  assert.ok(!('gone' in seen))

  // read limit
  const many = { revisions: {}, sessions: [], logs: {} }
  for (let i = 0; i < 5; i++) {
    many.revisions[`m${i}`] = 'x'
    many.sessions.push(sess(`m${i}`))
    many.logs[`m${i}`] = quietLog
  }
  const s2 = await setup(many)
  const limited = createConversationSource({ adapter: s2.adapter, store: s2.store, now: () => NOW, maxReads: 2 })
  await limited.detect()
  for (const id of Object.keys(many.revisions)) s2.adapter.revisions[id] = 'y'
  assert.equal((await limited.detect()).length, 2)
  assert.equal((await limited.detect()).length, 2)
  assert.equal((await limited.detect()).length, 1)
})

test('detect: disabled channel', async () => {
  const { src, store, adapter } = await setup({ revisions: { s: 'r' }, sessions: [sess('s')], logs: {} })
  await src.detect()
  await ops.updateChannelOp(store, { id: 'conversation', body: { enabled: false } })
  adapter.revisions.s = 'r2'
  assert.deepEqual(await src.detect(), [])
  assert.deepEqual(adapter.reads, [])
})

test('concurrent tails and changed sessions share one scan but never read excluded logs', async t => {
  const excluded = ['main', 'channel', 'private', 'side']
  const { src, adapter, store } = await setup({
    sessions: [sess('user'), sess('main'), sess('channel'), sess('private'), sess('side', { origin: 'side' })],
    ws: [{ id: 'wx', sessionIds: ['private'] }], logs: { user: [user(1, 'hello')] },
  })
  await ops.patchStateRuntimeOp(store, { mainSessionId: 'main' })
  await ops.patchChannelRuntimeOp(store, { id: 'conversation', patch: { sessionId: 'channel' } })
  const list = t.mock.method(adapter, 'listSessions')
  const [changed, tail, ...blocked] = await Promise.all([
    src.changedSessions(0), src.sessionTail('user'), ...excluded.map(id => src.sessionTail(id)),
  ])
  assert.equal(list.mock.callCount(), 1)
  assert.deepEqual(changed.map(s => s.sessionId), ['user'])
  assert.ok(tail.ok)
  for (const result of blocked) assert.equal(result.code, 'excluded')
  assert.deepEqual(adapter.reads, ['user'])
  adapter.sessions = []
  assert.deepEqual(await src.changedSessions(0), [])
  assert.equal(list.mock.callCount(), 2)
})

test('a failed session scan does not block the next query', async t => {
  const { src, adapter } = await setup({ sessions: [] })
  t.mock.method(adapter, 'listSessions', async () => { throw new Error('timeout') }, { times: 1 })
  await assert.rejects(src.sessionTail('user'), /timeout/)
  assert.deepEqual(await src.changedSessions(0), [])
})

test('sessionTail, changedSessions, workspaceActivity, anchorStates', async () => {
  const init = {
    revisions: { a: '1', b: '1', c: '1' },
    sessions: [sess('a', { updatedAt: NOW - 5 * MIN }), sess('b', { updatedAt: NOW - 50 * MIN }), sess('c', { updatedAt: NOW - 1 * MIN }), sess('side', { origin: 'side', updatedAt: NOW })],
    logs: { a: [user(1, 'q1'), asst(2, 'a1'), user(3, 'q2'), asst(4, 'a2')], c: [user(1, 'secret')] },
    archived: [],
    ws: [{ id: 'w1', title: 'Repo', sessionIds: ['a', 'b'] }, { id: 'wx', title: 'Plugin', sessionIds: ['c'] }, { id: 'w2', title: 'Empty', sessionIds: [] }],
  }
  const { src } = await setup(init)
  const tail = await src.sessionTail('a', 1)
  assert.ok(tail.ok)
  assert.deepEqual(tail.messages.map((m) => [m.role, m.text]), [['user', 'q2'], ['assistant', 'a2']])
  assert.equal(tail.workspaceId, 'w1')
  assert.equal((await src.sessionTail('c')).code, 'excluded')
  assert.equal((await src.sessionTail('side')).code, 'excluded')
  assert.equal((await src.sessionTail('zzz')).code, 'not-found')
  assert.equal((await src.sessionTail('b')).code, 'read-failed')
  const changed = await src.changedSessions(NOW - 60 * MIN)
  assert.deepEqual(changed.map((s) => s.sessionId), ['a', 'b'])
  assert.deepEqual(await src.workspaceActivity(), { w1: NOW - 5 * MIN, wx: NOW - 1 * MIN, w2: null })
  init.archived.push('a')
  assert.deepEqual(await src.anchorStates([{ externalId: 'a' }, { externalId: 'b' }, { externalId: 'zz' }]), { a: 'closed', b: 'unknown', zz: 'closed' })
  assert.deepEqual(await src.anchorStates([]), {})
})
