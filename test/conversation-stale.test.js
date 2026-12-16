// 回归：DSH 对「旧格式」会话日志给出的 revision 末尾带整个旧语料的 sha256
// （dsh-session-persistence-jsonl list()：`${fileRevision}:${corpusDigest}`）。
// 任何一个旧会话被改动/迁移/删除，所有旧会话的 revision 都会变，
// 对话渠道曾因此把 75 天前就没动过的 10 个会话当成新变化报出来。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createConversationSource } from '../host/conversation.js'
import { filterSessions, stableRevision, initialWatermark, advanceWatermark } from '../host/core/conversation-filter.js'
import { createStore, createMemoryBackend } from '../host/store.js'
import * as ops from '../host/ops.js'

const NOW = Date.UTC(2026, 11, 16, 12)
const MIN = 60_000
const DAY = 24 * 60 * MIN
const STAT = (ino, mtime) => `2049:${ino}:4096:${mtime}:${mtime}`
const DIGEST_A = 'e36e96135ea27dbf1d47029ebc4391888f8dab0422c41356fd9ee4ce7d00670a'
const DIGEST_B = '9db4c4361a9b49a577791359f942ec1875979a282030f255776e9ed7e6b44e9a'

const user = (t, text) => ({ type: 'user/message', time: t, data: { source: { kind: 'user' }, content: [{ type: 'text', text }] } })
const asst = (t, text) => ({ type: 'assistant/message', time: t, data: { message: { content: [{ type: 'text', text }] } } })

function fakeAdapter(init) {
  const a = {
    revisions: init.revisions, sessions: init.sessions, logs: init.logs, reads: [],
    async listRevisions() { return Object.entries(a.revisions).map(([id, revision]) => ({ id, revision })) },
    async listSessions() { return a.sessions },
    async readEvents(id) { a.reads.push(id); return a.logs[id] },
    archivedIds: () => [],
    workspaces: () => [],
  }
  return a
}
const old = (id) => ({ id, updatedAt: NOW - 75 * DAY, running: false, blank: false, origin: null, parentSessionId: null, title: `T ${id}` })

async function setup(init) {
  const clock = { t: NOW }
  const store = createStore({ backend: createMemoryBackend(), now: () => clock.t })
  await store.load()
  await ops.ensureBuiltinChannelsOp(store)
  const adapter = fakeAdapter(init)
  const src = createConversationSource({ adapter, store, now: () => clock.t })
  return { store, adapter, src, clock }
}

test('stableRevision strips only the legacy corpus digest', () => {
  assert.equal(stableRevision(`${STAT(1, 5)}:${DIGEST_A}`), STAT(1, 5))
  assert.equal(stableRevision(STAT(1, 5)), STAT(1, 5), 'current-format revision unchanged')
  assert.equal(stableRevision('r1'), 'r1')
  assert.equal(stableRevision(null), null)
  assert.equal(stableRevision(undefined), null)
})

test('filterSessions: a changed corpus digest alone is not a change', () => {
  const s = { id: 'a', origin: null, parentSessionId: null, workspaceId: null, running: false, archived: false, lastEventAt: NOW - 75 * DAY, revision: `${STAT(1, 5)}:${DIGEST_B}` }
  const run = (watermark) => filterSessions({ sessions: [s], ownSessionIds: [], excludedWorkspaceIds: [], watermark, now: NOW })
  assert.deepEqual(run({ a: `${STAT(1, 5)}:${DIGEST_A}` }).skipped, [{ id: 'a', reason: 'unchanged' }], 'old watermark with another digest')
  assert.deepEqual(run({ a: STAT(1, 5) }).skipped, [{ id: 'a', reason: 'unchanged' }], 'watermark stored without digest')
  assert.equal(run({ a: `${STAT(1, 6)}:${DIGEST_A}` }).candidates.length, 1, 'the session file itself changed')
  assert.equal(run({}).candidates.length, 1, 'unknown session is still a candidate')
  assert.deepEqual(initialWatermark([s]), { a: STAT(1, 5) })
  assert.deepEqual(advanceWatermark({}, [s]), { a: STAT(1, 5) })
})

test('detect: touching one legacy session does not re-report the other untouched legacy sessions', async () => {
  const ids = Array.from({ length: 12 }, (_, i) => `legacy${i}`)
  const revisions = Object.fromEntries(ids.map((id, i) => [id, `${STAT(100 + i, 1000 + i)}:${DIGEST_A}`]))
  const logs = Object.fromEntries(ids.map((id) => [id, [user(NOW - 75 * DAY, 'old question'), asst(NOW - 75 * DAY, 'old answer')]]))
  const { src, adapter, store } = await setup({ revisions, sessions: ids.map(old), logs })
  assert.deepEqual(await src.detect(), [], 'first run only sets the watermark')
  assert.equal(store.getChannel('conversation').progress.seen.legacy0, STAT(100, 1000), 'stored without the corpus digest')

  // 语料摘要变了（旧会话之一被迁移/删除/修改），但这 12 个会话自己的文件都没动。
  for (const id of ids) adapter.revisions[id] = `${stableRevision(adapter.revisions[id])}:${DIGEST_B}`
  assert.deepEqual(await src.detect(), [])
  assert.deepEqual(adapter.reads, [], 'no log was even read')
})

test('detect: a watermark written before the fix (with digest) does not produce stale items', async () => {
  const revisions = { s: `${STAT(7, 70)}:${DIGEST_A}` }
  const { src, adapter, store } = await setup({ revisions, sessions: [old('s')], logs: { s: [user(NOW - 75 * DAY, 'q')] } })
  await src.detect()
  const ch = store.getChannel('conversation')
  await store.transact((tx) => tx.putChannel({ ...ch, progress: { initializedAt: NOW - 8 * DAY, seen: { s: `${STAT(7, 70)}:${DIGEST_A}` } } }), { silent: true })
  adapter.revisions.s = `${STAT(7, 70)}:${DIGEST_B}`
  assert.deepEqual(await src.detect(), [])
  assert.deepEqual(adapter.reads, [])
})

test('detect: a legacy session whose own file changed is still reported once', async () => {
  const revisions = { s: `${STAT(7, 70)}:${DIGEST_A}`, other: `${STAT(8, 80)}:${DIGEST_A}` }
  const logs = { s: [user(NOW - 3 * 60 * MIN, 'continue?'), asst(NOW - 2 * 60 * MIN, 'Shall I?')], other: [user(NOW - 75 * DAY, 'q')] }
  const sessions = [{ ...old('s'), updatedAt: NOW - 3 * 60 * MIN }, old('other')]
  const { src, adapter, store } = await setup({ revisions, sessions, logs })
  await src.detect()
  adapter.revisions.s = `${STAT(7, 71)}:${DIGEST_B}`
  adapter.revisions.other = `${STAT(8, 80)}:${DIGEST_B}`
  const items = await src.detect()
  assert.deepEqual(items.map((i) => i.externalId), ['s'])
  assert.equal(store.getChannel('conversation').progress.seen.s, STAT(7, 71))
  assert.deepEqual(await src.detect(), [], 'read once')
})
