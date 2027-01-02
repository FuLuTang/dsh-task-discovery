import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { createApiHandler, API_PREFIX } from '../host/routes.js'
import { API_REVISION } from '../host/core/api-revision.js'
import { createStore, createMemoryBackend } from '../host/store.js'
import { createConfigService, storeConfigBackend } from '../host/config.js'
import * as ops from '../host/ops.js'
import { eventOutcome } from '../host/core/events.js'

const NOW = Date.UTC(2026, 11, 4, 12)
const MODEL = { provider: 'p', model: 'm' }

test('点击来源只在已授权且首次转为 clicked 时计数，旧链接与跳过可并存', async t => {
  const counts = []
  const { call, store, config } = await setup(t, { config: { telemetryLevel: 2 }, hooks: { telemetry: { count: k => counts.push(k) } } })
  for (const page of ['existing', 'new', 'private', 'off']) {
    if (page === 'off') await config.update({ telemetryLevel: 1 })
    const { id } = (await devEvent(call, { title: page })).body
    for (let i = 0; i < 2; i++) await call('POST', `/items/${id}/click`, { page: page === 'off' ? 'new' : page })
    assert.ok(!('page' in store.getEvent(id)))
  }
  assert.deepEqual(counts, ['clicks_existing_chat', 'clicks_new_chat'])
  const { id } = (await devEvent(call, { title: 'legacy' })).body
  await store.transact(tx => tx.putEvent({ ...tx.getEvent(id), linkClicked: true }))
  await call('POST', `/items/${id}/observe`, { action: 'link_click' })
  await call('POST', `/items/${id}/skip`)
  assert.equal(eventOutcome(store.getEvent(id)), 'link_opened')
  assert.equal(store.getEvent(id).status, 'skipped')
  assert.equal(store.getEvent(id).linkOpenedAt, undefined)
  assert.deepEqual(store.getState().feedbackQueue.filter(f => f.eventId === id).map(f => f.kind), ['skipped'])
})

/**
 * @param {import('node:test').TestContext} t
 * @param {{config?:object, hooks?:object, deps?:object, failStore?:boolean, ready?:Promise<any>}} [opts]
 */
async function setup(t, opts = {}) {
  const store = createStore({ backend: createMemoryBackend({ config: { mainModel: MODEL, channelModel: MODEL, debug: true, ...(opts.config ?? {}) } }), now: () => NOW })
  await store.load()
  await ops.ensureBuiltinChannelsOp(store)
  await ops.syncWorkspacesOp(store, { workspaces: [{ id: 'w_ded' }, { id: 'w_exc' }] })
  await ops.updateWorkspaceOp(store, { id: 'w_ded', patch: { type: 'dedicated' } })
  await ops.updateWorkspaceOp(store, { id: 'w_exc', patch: { type: 'excluded' } })
  if (opts.failStore) store.markFailed('disk on fire')
  const config = createConfigService({ backend: storeConfigBackend(store) })
  let n = 0
  const api = createApiHandler({
    ready: opts.ready ?? { store, config },
    hooks: opts.hooks ?? {},
    now: () => NOW,
    tz: 0,
    version: '9.9.9',
    newId: (p) => `${p}_${++n}`,
    keepAliveMs: 30,
    maxBodyBytes: 2048,
    ...(opts.deps ?? {}),
  })
  const server = http.createServer((req, res) => api.handler(req, res))
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}${API_PREFIX}`
  t.after(async () => {
    api.close()
    server.closeAllConnections?.()
    await new Promise((r) => server.close(r))
  })
  /** @param {string} method @param {string} path @param {unknown} [body] @param {Record<string,string>} [headers] */
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: body === undefined ? headers : { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    })
    const text = await res.text()
    return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers }
  }
  return { store, config, api, base, call }
}

const devEvent = (call, body) => call('POST', '/dev/events', { prompt: 'Do it', ...body })

test('遥测档位：配置保存后同步到条目，关闭时不调用观察钩子', async (t) => {
  const saved = [], observed = []
  const telemetry = { saved: () => saved.push(config.get().telemetryLevel), observe: (...args) => observed.push(args) }
  const { call, config } = await setup(t, { config: { telemetryLevel: 1 }, hooks: { telemetry } })
  const { id } = (await devEvent(call, { title: 'A' })).body
  assert.equal((await call('GET', '/items')).body.telemetryLevel, 1)
  assert.deepEqual((await call('POST', `/items/${id}/observe`, { action: 'seen' })).body, { ok: true })
  assert.deepEqual((await call('POST', `/items/${id}/observe`, { action: 'link_click' })).body, { ok: true })
  assert.deepEqual(observed, [])
  assert.equal((await call('PUT', '/config', { maxItems: 2 })).status, 200)
  assert.equal((await call('PUT', '/config', { telemetryLevel: 4 })).status, 400)
  assert.deepEqual(saved, [])
  for (const telemetryLevel of [2, 3, 1]) {
    const put = await call('PUT', '/config', { telemetryLevel })
    assert.equal(put.status, 200)
    for (const { body } of [put, await call('GET', '/config')]) {
      assert.equal(body.telemetryLevel, telemetryLevel)
      assert.equal(body.telemetryUserSet, true)
    }
    assert.equal((await call('GET', '/items')).body.telemetryLevel, telemetryLevel)
  }
  assert.deepEqual(saved, [2, 3, 1])
})

test('关闭遥测仍校验观察并在本地记录看到、直点链接和点击后发送', async (t) => {
  const observed = []
  const { call, store } = await setup(t, { config: { telemetryLevel: 1 }, hooks: { telemetry: { observe: (...args) => observed.push(args) } } })
  const { id } = (await devEvent(call, { title: 'A' })).body
  const post = body => call('POST', `/items/${id}/observe`, body)
  const sent = { action: 'sent', sent: true, sent_delay: 'lt_30s', sent_chars_added: 0, sent_chars_removed: 3 }
  assert.equal((await post({ ...sent, sent: false })).status, 400)
  assert.equal((await post({ action: 'detail' })).status, 400)
  assert.equal((await call('POST', '/items/ev_missing/observe', { action: 'seen' })).status, 404)
  const before = store.getEvent(id)
  assert.deepEqual((await post(sent)).body, { ok: true })
  assert.deepEqual((await post({ action: 'detail', detail_time: '1_3s' })).body, { ok: true })
  assert.deepEqual(store.getEvent(id), before)
  assert.deepEqual(store.getState().feedbackQueue, [])
  assert.deepEqual((await post({ action: 'seen' })).body, { ok: true })
  assert.equal(store.getEvent(id).firstShownAt, NOW)
  for (let i = 0; i < 2; i++) assert.deepEqual((await post({ action: 'link_click' })).body, { ok: true })
  assert.equal(store.getEvent(id).status, 'active')
  assert.equal(store.getEvent(id).linkOpenedAt, NOW)
  assert.equal(store.getState().feedbackQueue[0].linkOpenedAt, NOW)
  assert.equal(eventOutcome(store.getEvent(id)), 'link_opened')
  assert.deepEqual(store.getState().feedbackQueue.map(f => f.kind), ['link_click'])
  await call('POST', `/items/${id}/click`)
  assert.equal(store.getState().feedbackQueue.at(-1).sent, true)
  assert.deepEqual((await post(sent)).body, { ok: true })
  assert.equal(store.getEvent(id).sentAfterClick, true)
  assert.equal(eventOutcome(store.getEvent(id)), 'sent')
  const queue = store.getState().feedbackQueue
  assert.deepEqual(queue.map(f => f.kind), ['link_click', 'clicked'])
  assert.deepEqual([queue[1].sent, queue[1].sent_chars_added, queue[1].sent_chars_removed], [true, 0, 3])
  assert.deepEqual(observed, [])
})

test('先发送再点击只合并第一次；跨档只合并本地，不追溯上传', async t => {
  const observed = []
  const { call, store, config } = await setup(t, { config: { telemetryLevel: 2 }, hooks: { telemetry: { observe: (...args) => observed.push(args) } } })
  const sent = { action: 'sent', sent: true, sent_delay: 'lt_30s', sent_chars_added: 4, sent_chars_removed: 1 }
  for (const change of [false, true]) {
    const { id } = (await devEvent(call, { title: 'A' })).body
    await call('POST', `/items/${id}/observe`, { ...sent, text: '不传' })
    await call('POST', `/items/${id}/observe`, { ...sent, sent_chars_added: 99 })
    assert.deepEqual(observed, [])
    if (change) { await config.update({ telemetryLevel: 1 }); await config.update({ telemetryLevel: 2 }) }
    await call('POST', `/items/${id}/click`)
    await call('POST', `/items/${id}/click`)
    await call('POST', `/items/${id}/observe`, sent)
    const rows = store.getState().feedbackQueue.filter(f => f.eventId === id)
    assert.equal(rows.length, 1); assert.equal(rows[0].sent_chars_added, 4)
    if (!change) assert.deepEqual(observed.shift()[1], sent)
    assert.deepEqual(observed, [])
  }
})

test('遥测观察：基础档仅转交原条目和白名单字段，拒绝无效延迟和字符数', async (t) => {
  const observed = []
  const { call, store } = await setup(t, { config: { telemetryLevel: 2 }, hooks: { telemetry: { observe: (...args) => observed.push(args) } } })
  const { id } = (await devEvent(call, { title: 'A' })).body
  const post = body => call('POST', `/items/${id}/observe`, body)
  const original = store.getEvent(id)
  assert.deepEqual(observed, [])
  assert.deepEqual((await post({ action: 'seen', text: '不传' })).body, { ok: true })
  assert.deepEqual(observed.shift(), [original, { action: 'seen' }])
  const seen = store.getEvent(id)
  assert.deepEqual((await post({ action: 'link_click', url: 'https://example.test/private', sessionId: 's_private', sent: true })).body, { ok: true })
  assert.deepEqual(observed.shift(), [seen, { action: 'link_click' }])
  assert.equal(store.getEvent(id).status, 'active')
  assert.deepEqual(store.getState().feedbackQueue.map(f => f.kind), ['link_click'])
  for (const detail_time of ['lt_1s', '1_3s', '3_10s', 'gte_10s']) {
    const data = { action: 'detail', detail_time }
    assert.deepEqual((await post({ ...data, text: '不传' })).body, { ok: true })
    assert.deepEqual(observed.shift(), [store.getEvent(id), data])
  }
  assert.equal((await post({ action: 'hover' })).status, 400)
  for (const detail_time of [undefined, 'unknown', 3, 'lt_30s']) assert.equal((await post({ action: 'detail', detail_time })).status, 400)
  await call('POST', `/items/${id}/click`)
  for (const action of ['seen', 'link_click']) assert.equal((await post({ action })).status, 200)
  assert.deepEqual(observed, [])
  for (const sent_delay of ['lt_30s', '30s_2m', '2_5m', 'gte_5m']) {
    const other = (await devEvent(call, { title: sent_delay })).body.id
    await call('POST', `/items/${other}/click`)
    const clicked = store.getEvent(other)
    const data = { action: 'sent', sent: true, sent_delay, sent_chars_added: 0, sent_chars_removed: 3 }
    assert.deepEqual((await call('POST', `/items/${other}/observe`, { ...data, text: '不传', event: { title: '伪造' }, prompt: '不传' })).body, { ok: true })
    assert.deepEqual(observed.shift(), [clicked, data])
  }
  const sent = { action: 'sent', sent: true, sent_delay: 'lt_30s' }
  for (const sent_delay of ['lt_1m', '1_5m', '5_30m', 'gte_30m', 'not_sent']) assert.equal((await post({ ...sent, sent_delay })).status, 400)
  assert.equal((await post(sent)).status, 200)
  assert.deepEqual(JSON.parse(JSON.stringify(observed.shift()[1])), sent)
  for (const patch of [{ action: 'unknown' }, { sent: 'yes' }, { sent: false }, { sent_delay: undefined }, { sent_delay: 'later' }, { sent_delay: 30 }, { sent_chars_added: -1 }, { sent_chars_added: '3' }, { sent_chars_removed: 1.5 }, { sent_chars_removed: null }]) {
    assert.equal((await post({ ...sent, ...patch })).status, 400, JSON.stringify(patch))
  }
  assert.equal((await call('POST', '/items/ev_missing/observe', { action: 'seen' })).status, 404)
  assert.deepEqual(observed, [])
})

test('关档仍可补点踩原因：点踩即时生效，未投递合并，已投递只补发一次', async (t) => {
  const { call, store } = await setup(t, { config: { telemetryLevel: 1 } })
  const reason = (id, value) => call('POST', `/items/${id}/reason`, { reason: value })
  assert.equal((await reason('ev_missing', 'done')).status, 404)
  const plain = (await devEvent(call, { title: '普通跳过' })).body.id
  await call('POST', `/items/${plain}/skip`)
  assert.equal((await reason(plain, 'done')).status, 400)
  for (const value of ['done', 'not_important', 'irrelevant', 'incorrect', 'bad_timing', 'outdated', 'timing']) {
    const expected = ['outdated', 'timing'].includes(value) ? 'bad_timing' : value
    const { id } = (await devEvent(call, { title: value })).body
    assert.equal((await reason(id, value)).status, 400)
    assert.equal((await call('POST', `/items/${id}/skip`, { reason: 'not-interested' })).status, 200)
    assert.equal(store.getEvent(id).status, 'skipped')
    const queue = () => store.getState().feedbackQueue.filter(f => f.eventId === id)
    assert.deepEqual(queue().map(f => [f.reason, f.downReason]), [['not-interested', undefined]])
    assert.equal((await reason(id, 'other')).status, 400)
    const late = value === 'timing'
    if (late) await store.transact(tx => { tx.state.feedbackQueue = [] })
    assert.deepEqual((await reason(id, value)).body, { ok: true })
    assert.deepEqual((await reason(id, expected)).body, { ok: true })
    assert.equal(store.getEvent(id).downReason, expected)
    assert.deepEqual(queue().map(f => [f.downReason, Boolean(f.reasonOnly)]), [[expected, late]])
  }
})

test('预览：仅请求时调用，支持同步或异步钩子，关档也能查看', async (t) => {
  const result = { samples: [{ before: { channel: '', title: 'A', detail: 'B' }, after: { channel: '', title: 'A', detail: 'B' } }] }
  for (const telemetryLevel of [1, 2, 3]) {
    let calls = 0
    const preview = () => { calls++; return telemetryLevel === 2 ? Promise.resolve(result) : result }
    const { call } = await setup(t, { config: { telemetryLevel }, hooks: { telemetry: { preview } } })
    await call('GET', '/config')
    assert.equal(calls, 0)
    assert.deepEqual((await call('GET', '/telemetry/preview')).body, result)
    assert.equal(calls, 1)
  }
})

test('items: display flow, click, skip, rev', async (t) => {
  const { call, store } = await setup(t)
  const r0 = await call('GET', '/items')
  assert.equal(r0.status, 200)
  assert.equal(r0.body.state, 'ok')
  assert.deepEqual(r0.body.items, [])
  assert.equal(r0.body.max, 3)
  const a = await devEvent(call, { title: 'Reply to Alice', anchor: { externalId: 'mail-1', url: 'https://mail/1' }, channelId: 'conversation' })
  assert.equal(a.status, 200, JSON.stringify(a.body))
  const b = await devEvent(call, { title: 'Weekly report' })
  const c = await devEvent(call, { title: '部署新版本', scope: 'w_ded' })
  assert.equal(c.status, 200)
  const items = await call('GET', '/items')
  assert.deepEqual(items.body.items.map((i) => i.title), ['Reply to Alice', 'Weekly report'])
  assert.equal(items.body.items[0].icon, 'messages-square')
  assert.equal(items.body.items[0].channelName, 'Conversations')
  assert.ok(!('url' in items.body.items[0]), 'no separate link (revision 4)')
  const rev = items.body.rev
  assert.equal((await call('POST', `/items/${a.body.id}/click`)).status, 200)
  assert.equal((await call('POST', `/items/${a.body.id}/click`)).status, 200, 'idempotent')
  assert.equal((await call('POST', `/items/${a.body.id}/skip`)).status, 200, 'idempotent on any tombstone')
  assert.equal(store.getEvent(a.body.id).status, 'clicked', 'tombstones stay')
  assert.equal((await call('POST', `/items/${b.body.id}/skip`)).status, 200)
  assert.deepEqual(store.getState().feedbackQueue.map((f) => [f.kind, f.eventId, f.scope, f.workspaceId]), [['clicked', a.body.id, 'global', null], ['skipped', b.body.id, 'global', null]])
  assert.equal((await call('POST', '/items/ev_nope/skip')).status, 404)
  assert.equal((await call('POST', '/items/bad%20id/skip')).status, 400)
  const after = await call('GET', '/items')
  assert.deepEqual(after.body.items, [])
  assert.ok(after.body.rev > rev)
  assert.equal(store.getEvent(b.body.id).status, 'skipped')
})

test('items: session workspace resolution (dedicated / excluded)', async (t) => {
  const hooks = { resolveSessionWorkspace: (id) => ({ s_ded: 'w_ded', s_exc: 'w_exc' })[id] ?? null }
  const { call } = await setup(t, { hooks })
  await devEvent(call, { title: 'global one' })
  await devEvent(call, { title: 'dedicated one', scope: 'w_ded' })
  assert.deepEqual((await call('GET', '/items?sessionId=s_ded')).body.items.map((i) => i.title), ['dedicated one', 'global one'])
  assert.deepEqual((await call('GET', '/items?sessionId=s_ded')).body.items.map((i) => i.scope), ['workspace', 'global'])
  assert.deepEqual((await call('GET', '/items?sessionId=s_other')).body.items.map((i) => i.scope), ['global'])
  assert.deepEqual((await call('GET', '/items?sessionId=s_exc')).body.items, [])
  assert.deepEqual((await call('GET', '/items?sessionId=s_other')).body.items.map((i) => i.title), ['global one'])
  assert.equal((await call('GET', '/items?sessionId=../../x')).status, 400)
})

test('items: pushed items are scope "other" with their home workspace; at home they are "workspace"', async (t) => {
  const hooks = {
    resolveSessionWorkspace: (id) => ({ s_ded: 'w_ded', s_gen: 'w_gen', s_exc: 'w_exc' })[id] ?? null,
    listWorkspaces: () => [{ id: 'w_ded', path: '/a', title: 'Alpha' }, { id: 'w_gen', path: '/g', title: 'Gamma' }, { id: 'w_exc', path: '/c', title: 'C' }],
  }
  const { call, store } = await setup(t, { hooks })
  await ops.syncWorkspacesOp(store, { workspaces: [{ id: 'w_ded' }, { id: 'w_exc' }, { id: 'w_gen' }] })
  await devEvent(call, { title: 'global one', pushGlobal: true })
  await devEvent(call, { title: 'ded pushed', scope: 'w_ded', pushGlobal: true })
  await devEvent(call, { title: 'ded quiet', scope: 'w_ded' })
  await devEvent(call, { title: 'gen pushed', scope: 'w_gen', pushGlobal: true })
  const view = async (sid) => (await call('GET', `/items${sid ? `?sessionId=${sid}` : ''}`)).body.items.map((i) => [i.title, i.scope, i.home])
  assert.deepEqual(await view('s_ded'), [['ded pushed', 'workspace', undefined], ['ded quiet', 'workspace', undefined], ['gen pushed', 'other', { id: 'w_gen', name: 'Gamma' }]])
  assert.deepEqual(await view('s_gen'), [['ded pushed', 'other', { id: 'w_ded', name: 'Alpha' }], ['gen pushed', 'workspace', undefined], ['global one', 'global', undefined]], 'a general workspace shows its own pushed item as its own')
  assert.deepEqual(await view(null), [['ded pushed', 'other', { id: 'w_ded', name: 'Alpha' }], ['gen pushed', 'other', { id: 'w_gen', name: 'Gamma' }], ['global one', 'global', undefined]])
  assert.deepEqual(await view('s_exc'), [])
})

test('items: without workspace names the home has only its id', async (t) => {
  const { call, store } = await setup(t)
  await ops.createEventOp(store, { input: { title: 'pushed', prompt: 'p', channelId: 'dev', pushGlobal: true }, scope: 'w_ded', config: { listCap: 10 } })
  assert.deepEqual((await call('GET', '/items')).body.items.map((i) => [i.scope, i.home]), [['other', { id: 'w_ded' }]])
})

test('POST /workspaces/:id/sessions creates an ordinary conversation in a known workspace', async (t) => {
  const created = []
  const counts = []
  const hooks = {
    telemetry: { count: (...args) => counts.push(args) },
    listWorkspaces: () => [{ id: 'w_ded', path: '/a', title: 'Alpha' }],
    createSession: async (workspaceId) => { created.push(workspaceId); return { sessionId: `s_new_${created.length}` } },
  }
  const { call } = await setup(t, { hooks, config: { telemetryLevel: 2 } })
  const r = await call('POST', '/workspaces/w_ded/sessions')
  assert.equal(r.status, 200)
  assert.deepEqual(r.body, { sessionId: 's_new_1' })
  assert.deepEqual(created, ['w_ded'])
  assert.equal((await call('POST', '/workspaces/w_gone/sessions')).status, 404)
  assert.equal((await call('POST', '/workspaces/bad%20id/sessions')).status, 400)
  assert.deepEqual(created, ['w_ded'], 'nothing created for an unknown workspace')
  const { call: bare } = await setup(t, { hooks: { listWorkspaces: hooks.listWorkspaces } })
  assert.equal((await bare('POST', '/workspaces/w_ded/sessions')).status, 501)
  assert.deepEqual(counts, [])
})

test('跨区创建会话失败：仅启用时计数一次，计数异常不覆盖原错误', async (t) => {
  for (const telemetryLevel of [1, 2, 3]) {
    const counts = []
    const hooks = {
      listWorkspaces: () => [{ id: 'w_ded' }],
      createSession: async () => { throw new Error('private failure') },
      telemetry: { async count(...args) { counts.push(args); throw new Error('counter failed') } },
    }
    const warnings = []
    const { call } = await setup(t, { hooks, config: { telemetryLevel }, deps: { logger: { warn: msg => warnings.push(msg) } } })
    const result = await call('POST', '/workspaces/w_ded/sessions')
    assert.equal(result.status, 500)
    assert.match(warnings.join('\n'), /private failure/)
    assert.deepEqual(counts, telemetryLevel === 1 ? [] : [['other_ws_open_failed']])
  }
})

test('click / skip with sessionId records the session workspace in feedback', async (t) => {
  const hooks = { resolveSessionWorkspace: (id) => ({ s_ded: 'w_ded' })[id] ?? null }
  const { call, store } = await setup(t, { hooks })
  const e = (await devEvent(call, { title: 'ded item', scope: 'w_ded' })).body
  const g = (await devEvent(call, { title: 'glob item' })).body
  assert.equal((await call('POST', `/items/${e.id}/skip?sessionId=s_ded`)).status, 200)
  assert.equal((await call('POST', `/items/${g.id}/click?sessionId=s_ded`)).status, 200)
  assert.deepEqual(store.getState().feedbackQueue.map((f) => [f.kind, f.title, f.scope, f.workspaceId]), [['skipped', 'ded item', 'w_ded', 'w_ded'], ['clicked', 'glob item', 'global', 'w_ded']])
  assert.equal((await call('POST', `/items/${g.id}/click?sessionId=bad%20id`)).status, 400)
})

test('展示记录：获取列表不算看到，只有 seen 计展示天数，不改 rev', async (t) => {
  const { call, store } = await setup(t)
  const a = (await devEvent(call, { title: 'shown' })).body
  const rev = store.getState().rev
  const changes = []
  store.subscribe((c) => changes.push(c))
  await call('GET', '/items')
  assert.equal(store.getEvent(a.id).shownDays, 0, 'session-less polling stays read-only')
  const r = await call('GET', '/items?sessionId=s1')
  assert.equal(r.body.rev, rev)
  assert.equal(store.getEvent(a.id).shownDays, 0)
  assert.equal((await call('POST', `/items/${a.id}/observe`, { action: 'seen' })).status, 200)
  const e = store.getEvent(a.id)
  assert.deepEqual([e.firstShownAt, e.lastShownAt, e.shownDays], [NOW, NOW, 1])
  await call('POST', `/items/${a.id}/observe`, { action: 'seen' })
  assert.equal(store.getEvent(a.id).shownDays, 1, 'once per local day')
  assert.equal(store.getState().rev, rev)
  assert.ok(changes.every((c) => !c.revChanged))
})

test('items and status when unconfigured / disabled / store failed', async (t) => {
  const un = await setup(t, { config: { mainModel: null } })
  const r = await un.call('GET', '/items')
  assert.equal(r.body.state, 'unconfigured')
  assert.deepEqual(r.body.problems.map((p) => p.code), ['no-main-model'])
  const st = await un.call('GET', '/status')
  assert.equal(st.body.state, 'unconfigured')
  assert.equal(st.body.nextScriptRoundAt, null, 'like the scheduler: nothing runs while unconfigured')
  assert.equal(st.body.version, '9.9.9')
  assert.equal(st.body.api, API_REVISION)

  const off = await setup(t, { config: { enabled: false } })
  assert.equal((await off.call('GET', '/items')).body.state, 'disabled')

  const failed = await setup(t, { failStore: true })
  const fi = await failed.call('GET', '/items')
  assert.equal(fi.body.state, 'error')
  assert.equal(fi.body.problems[0].code, 'store-failed')
  const w = await failed.call('PUT', '/config', { maxItems: 2 })
  assert.equal(w.status, 503)
  assert.equal(w.body.error.code, 'store-failed')
})

test('status fields and facts', async (t) => {
  const { call } = await setup(t, { deps: { facts: () => ({ roundRunning: true, modelAvailable: () => false }) } })
  const st = await call('GET', '/status')
  assert.equal(st.body.state, 'error')
  assert.equal(st.body.roundRunning, true)
  assert.equal(st.body.budgetExhausted, false)
  assert.equal(st.body.mainSessionId, null)
  assert.deepEqual(Object.keys(st.body).sort(), ['api', 'budgetExhausted', 'frozen', 'lastCompaction', 'lastDiscoveryAt', 'lastScriptRoundAt', 'main', 'mainLastCompactedAt', 'mainSessionId', 'nextScriptRoundAt', 'oldestPendingAt', 'pace', 'problems', 'roundRunning', 'state', 'version'])
  assert.equal(st.body.lastCompaction, null)
  assert.equal(st.body.mainLastCompactedAt, null)
  const { effective, preview, ...pace } = st.body.pace
  assert.deepEqual(preview.balanced, effective)
  assert.ok(preview.active.mainWakeHours < effective.mainWakeHours && effective.mainWakeHours < preview.frugal.mainWakeHours)
  assert.deepEqual(pace, { k: 1, level: 3, reason: 'steady', awayDays: 0 })
  assert.equal(effective.paceMultiplier, 1)
  assert.ok(effective.mainWakeHours > 17 && effective.mainWakeHours <= 24)
  assert.equal(effective.scriptIntervalMin, effective.scriptIntervalRangeMin[0])
  assert.equal(effective.reviewEveryDays * 24, effective.reviewEveryHours)
  assert.equal(effective.discoveryEveryDays * 24, effective.discoveryEveryHours)
  assert.ok(effective.channelPendingRangeHours[0] < effective.channelQuietRangeHours[0])
  assert.equal(st.body.frozen, true, 'no main conversation: frozen')
  // models unavailable with a main conversation: scripts still run, so the next round is a real time
  const down = await setup(t, { config: { mainModel: { provider: 'p', model: 'm' }, channelModel: { provider: 'p', model: 'm' } }, deps: { facts: () => ({ modelAvailable: () => false, mainState: 'ok' }) } })
  const row = { at: NOW, source: 'auto', target: 'main', status: 'success', beforeTokens: 50000, afterTokens: 20000, error: null, reason: null }
  await ops.recordCompactionOp(down.store, row)
  const ds = await down.call('GET', '/status')
  assert.deepEqual(ds.body.lastCompaction, row)
  assert.equal(ds.body.mainLastCompactedAt, NOW)
  assert.deepEqual([ds.body.state, ds.body.problems.map((p) => p.code)], ['error', ['model-unavailable', 'model-unavailable']])
  assert.equal(typeof ds.body.nextScriptRoundAt, 'number')
  await down.store.transact(tx => {
    tx.state.lastScriptRoundAt = NOW
    tx.state.paceRates.channels.conversation = { scriptAt: NOW - 600000 }
  })
  const next = (await down.call('GET', '/status')).body
  assert.equal(next.nextScriptRoundAt, NOW - 600000 + next.pace.effective.scriptIntervalMin * 60000)
  await down.store.transact(tx => tx.putChannel({ ...tx.getChannel('conversation'), enabled: false }))
  assert.equal((await down.call('GET', '/status')).body.nextScriptRoundAt, null)
  assert.deepEqual(st.body.main, { sessionId: null, state: 'never-created' })
})

test('main binding: missing main makes the plugin unconfigured with main-missing', async (t) => {
  const { call } = await setup(t, {
    deps: { facts: () => ({ mainState: 'archived' }) },
    hooks: { mainBinding: () => ({ sessionId: 's_main', state: 'archived' }), openMain: () => null, createMain: async () => ({ sessionId: 's_new' }) },
  })
  await call('PUT', '/config', { mainModel: { provider: 'p', model: 'm' }, channelModel: { provider: 'p', model: 'm' } })
  const st = await call('GET', '/status')
  assert.equal(st.body.state, 'unconfigured')
  assert.deepEqual(st.body.main, { sessionId: 's_main', state: 'archived' })
  assert.equal(st.body.problems[0].code, 'main-missing')
  const open = await call('POST', '/main/open')
  assert.equal(open.status, 404)
  assert.equal(open.body.error.code, 'main-missing')
  assert.deepEqual((await call('POST', '/main/create')).body, { sessionId: 's_new' })
})

test('creation receives the active locale before presence; changed locale bypasses hourly dedup only for the snapshot', async t => {
  const { call, store } = await setup(t, { hooks: { createMain: async () => ({ locale: store.getState().uiLocale }) } })
  assert.deepEqual((await call('POST', '/main/create', { uiLocale: 'zh-CN' })).body, { locale: 'zh' })
  await call('POST', '/presence', { uiLocale: 'zh' })
  const before = store.getState()
  store.now = () => NOW + 1
  await call('POST', '/presence', { uiLocale: 'fr' })
  assert.deepEqual(store.getState(), { ...before, uiLocale: 'fr' })
  await call('POST', '/presence')
  assert.equal(store.getState().uiLocale, 'fr')
})

test('POST /main/create refuses while the main conversation is valid', async (t) => {
  const { call } = await setup(t, { hooks: { createMain: async () => { throw Object.assign(new Error('valid'), { code: 'main-exists' }) } } })
  const r = await call('POST', '/main/create')
  assert.equal(r.status, 409)
  assert.equal(r.body.error.code, 'main-exists')
})

const gapCard = { title: 'Connect', detail: 'Reads shared files', prompt: 'Show me this source' }
const offered = { id: 'gap_one', what: 'Files', sightings: [], status: 'offered', statusAt: NOW, offeredAt: NOW, offer: gapCard }

test('gap offer: fetch never starts the clock; shown is idempotent and a week of display ends the offer', async t => {
  const { call, store } = await setup(t)
  const day = 86_400_000
  assert.deepEqual((await call('GET', '/gap-offer')).body, { offer: null })
  await store.transact(tx => tx.putGap(offered))
  const before = store.getState()
  let time = NOW + 28 * day
  store.now = () => time
  const get = async () => (await call('GET', '/gap-offer')).body.offer
  const shown = async () => (await call('POST', '/gap-offer/gap_one', { action: 'shown' })).body
  assert.deepEqual(await get(), { id: offered.id, ...gapCard })
  assert.equal(store.getGap(offered.id).firstShownAt, undefined)
  assert.deepEqual(await shown(), { ok: true })
  time += 7 * day - 1
  assert.deepEqual(await shown(), { ok: true })
  assert.equal(store.getGap(offered.id).firstShownAt, NOW + 28 * day)
  assert.ok(await get())
  assert.equal(store.getState(), before)
  time++
  assert.equal(await get(), null)
  assert.equal(store.getGap(offered.id).statusReason, '无人理会')
  assert.equal(store.getGap(offered.id).status, 'declined')
  assert.equal(store.getState().lastUserSeenAt, NOW)
  assert.equal((await call('POST', '/gap-offer/gap_one', { action: 'open' })).status, 404)
})

for (const action of ['open', 'dismiss', 'not-interested']) test(`gap offer: ${action} records presence but not event feedback`, async t => {
  const { call, store } = await setup(t)
  await store.transact(tx => tx.putGap(offered))
  const before = store.getState()
  store.now = () => NOW + 1234
  assert.equal((await call('POST', '/gap-offer/gap_one', { action: 'other' })).status, 400)
  assert.deepEqual((await call('POST', '/gap-offer/gap_one', { action })).body, { ok: true })
  assert.deepEqual((await call('GET', '/gap-offer')).body, { offer: null })
  assert.equal(store.getGap(offered.id).status, action === 'open' ? 'accepted' : 'declined')
  assert.equal(store.getState().lastUserSeenAt, NOW + 1234)
  assert.deepEqual(store.getState().paceRates, before.paceRates)
  assert.deepEqual(store.getState().feedbackQueue, [])
  assert.deepEqual(store.listEvents(), [])
})

test('presence queues one catch-up without rewriting state in the same hour', async t => {
  const { call, store } = await setup(t)
  await store.transact(tx => { tx.state.lastUserSeenAt = NOW - 86_400_000 })
  assert.deepEqual((await call('POST', '/presence')).body, { ok: true })
  const before = store.getState()
  assert.equal(before.lastUserSeenAt, NOW)
  assert.equal(before.catchUp.since, NOW - 86_400_000)
  store.now = () => NOW + 1
  assert.equal((await call('POST', '/presence')).status, 200)
  assert.equal(store.getState(), before)
  store.now = () => NOW + 3_600_000
  await call('POST', '/presence')
  assert.equal(store.getState().lastUserSeenAt, NOW + 3_600_000)
  assert.deepEqual(store.getState().catchUp, before.catchUp)
})

test('config get/put with validation', async (t) => {
  const { call } = await setup(t)
  const g = await call('GET', '/config')
  assert.equal(g.body.maxItems, 3)
  assert.equal(Object.keys(g.body).length, 31)
  assert.equal(g.body.slowEnabled, false)
  assert.equal(g.body.slowTimeZone, 'Asia/Shanghai')
  const slow = { slowEnabled: true, slowTimeZone: 'UTC', slowFactor: 4, slowPeriods: [{ days: [1, 5], startMin: 600, endMin: 720 }] }
  assert.equal((await call('PUT', '/config', slow)).status, 200)
  assert.equal((await call('PUT', '/config', { slowFactor: 3 })).status, 400)
  const saved = (await call('GET', '/config')).body
  for (const [k, v] of Object.entries(slow)) assert.deepEqual(saved[k], v)
  assert.equal(g.body.budgetUnits, 13_000_000)
  assert.equal((await call('PUT', '/config', { timeZone: 'Invalid/Fake' })).status, 400)
  await call('POST', '/presence', { timeZone: 'Europe/Paris' })
  await call('POST', '/presence', { timeZone: 'Asia/Shanghai' })
  assert.equal((await call('GET', '/usage')).body.timeZone, 'Europe/Paris')
  assert.ok([1, 2].includes(g.body.telemetryLevel))
  assert.equal(g.body.telemetryUserSet, false)
  assert.equal(g.body.compactMinPercent, 40)
  assert.equal(g.body.listCap, 6)
  assert.equal(g.body.intensity, 'balanced')
  const preset = await call('PUT', '/config', { intensity: 'frugal' })
  assert.deepEqual([preset.body.intensity, preset.body.budgetUnits, preset.body.scriptIntervalMin], ['frugal', 13_000_000, 120])
  const custom = await call('PUT', '/config', { budgetUnits: 200 })
  assert.equal(custom.body.intensity, 'frugal')
  assert.equal((await call('PUT', '/config', { intensity: 'active' })).body.budgetUnits, 200)
  const p = await call('PUT', '/config', { maxItems: 2, outputLanguage: 'zh' })
  assert.equal(p.status, 200)
  assert.equal(p.body.maxItems, 2)
  const bad = await call('PUT', '/config', { maxItems: 0, nope: 1 })
  assert.equal(bad.status, 400)
  assert.equal(bad.body.error.code, 'invalid-config')
  assert.equal(bad.body.error.details.errors.length, 2)
  assert.equal((await call('PUT', '/config', '[1]')).status, 400)
  assert.equal((await call('PUT', '/config', '{oops')).body.error.code, 'invalid-json')
  assert.equal((await call('GET', '/config')).body.maxItems, 2)
})

test('missing hooks answer 501; present hooks are used', async (t) => {
  const none = await setup(t)
  for (const [m, p] of [['GET', '/models'], ['GET', '/workspaces'], ['POST', '/run'], ['POST', '/main/open'], ['POST', '/channels/conversation/run'], ['POST', '/channels/conversation/open'], ['DELETE', '/channels/ch_none']]) {
    const r = await none.call(m, p)
    assert.equal(r.status, 501, `${m} ${p}`)
    assert.equal(r.body.error.code, 'not-implemented')
  }
  let ran = 0
  const hooks = {
    listModels: async () => [{ provider: 'p', model: 'm', label: 'M', reasoningEfforts: ['low', 'high'] }],
    listWorkspaces: async () => [{ id: 'w_ded', path: '/a', title: 'A' }, { id: 'w_new', path: '/b', title: 'B' }, { id: 'w_int', path: '/c', title: 'C', internal: true }],
    runNow: async () => { ran++ },
    openMain: async () => 'sess_main',
    runChannel: async (ch) => [{ scriptId: 's', ok: true, error: null, itemCount: 0, durationMs: 1, ch: ch.id }],
    openChannel: async (ch) => (ch.sessionId ? { sessionId: ch.sessionId } : null),
    wakeChannel: async (ch) => (ch.id === 'conversation' ? { started: false, reason: 'nothing' } : { started: true }),
  }
  const { call, store } = await setup(t, { hooks })
  assert.deepEqual((await call('GET', '/models')).body, { models: [{ provider: 'p', model: 'm', label: 'M', reasoningEfforts: ['low', 'high'] }] })
  const ws = (await call('GET', '/workspaces')).body.workspaces
  assert.deepEqual(ws.map((w) => [w.id, w.type, w.classified, w.internal]), [['w_ded', 'dedicated', true, false], ['w_new', 'general', false, false], ['w_int', 'excluded', true, true]])
  // index.js keeps the store in step with DSH's list (syncWorkspacesOp on start and on change).
  await ops.syncWorkspacesOp(store, { workspaces: [{ id: 'w_ded' }, { id: 'w_exc' }, { id: 'w_new' }, { id: 'w_int' }], internalIds: ['w_int'] })
  const put = await call('PUT', '/workspaces/w_new', { type: 'dedicated', description: 'repo' })
  assert.deepEqual(put.body, { id: 'w_new', type: 'dedicated', description: 'repo', classified: true, setBy: 'user' })
  assert.equal((await call('GET', '/workspaces')).body.workspaces.find(w => w.id === 'w_new').setBy, 'user')
  assert.equal((await call('PUT', '/workspaces/w_int', { type: 'general' })).status, 409)
  assert.equal((await call('PUT', '/workspaces/w_zzz', { type: 'general' })).status, 404)
  assert.equal((await call('PUT', '/workspaces/w_new', { type: 'x' })).status, 400)
  assert.deepEqual((await call('POST', '/run')).body, { started: true })
  await new Promise((r) => setImmediate(r))
  assert.equal(ran, 1)
  assert.deepEqual((await call('POST', '/main/open')).body, { sessionId: 'sess_main' })
  assert.equal((await call('POST', '/channels/conversation/run')).body.results[0].ch, 'conversation')
  const noSess = await call('POST', '/channels/conversation/open')
  assert.equal(noSess.status, 409)
  assert.equal(noSess.body.error.code, 'no-session')
  await store.transact((tx) => tx.putChannel({ ...tx.getChannel('conversation'), sessionId: 'sess_c' }))
  assert.deepEqual((await call('POST', '/channels/conversation/open')).body, { sessionId: 'sess_c' })
  assert.deepEqual((await call('POST', '/channels/conversation/wake')).body, { started: false, reason: 'nothing' })
  assert.deepEqual((await call('POST', '/channels/ch_nope/wake')).body, { started: false, reason: 'gone' })
  assert.equal((await call('POST', '/channels/ch_nope/run')).status, 404)
})

test('status shows only the oldest actionable report; successful reads survive failures', async t => {
  const { call, store } = await setup(t)
  const oldest = async () => (await call('GET', '/status')).body.oldestPendingAt
  const read = async () => (await call('GET', '/channels')).body.channels.find(c => c.id === 'conversation').lastReadAt
  assert.equal(await oldest(), null)
  assert.equal(await read(), null)
  const relay = { id: 'a', channelId: 'conversation', name: 'chat', at: NOW - 300, origin: 'plugin', error: null, text: '' }
  await ops.queueRelayOp(store, { ...relay, quiet: true })
  await ops.queueRelayOp(store, { ...relay, id: 'bg', background: true })
  assert.equal(await oldest(), null)
  await ops.queueRelayOp(store, { ...relay, id: 'b', text: 'latest', at: NOW - 100 })
  await ops.queueRelayOp(store, { ...relay, id: 'c', text: 'first', at: NOW - 200 })
  assert.equal(await oldest(), NOW - 200)
  await ops.takeRelaysOp(store, { ids: ['b', 'c'] })
  assert.equal(await oldest(), null)
  await ops.recordReportOp(store, relay, true)
  assert.equal(await read(), relay.at)
  await ops.recordReportOp(store, { ...relay, at: NOW, error: 'failed', text: 'partial' }, false)
  assert.equal(await read(), relay.at)
  await ops.recordReportOp(store, { ...relay, at: NOW, text: 'ok' }, false)
  assert.equal(await read(), NOW)
})

test('channels CRUD', async (t) => {
  const deleted = []
  const { call, store } = await setup(t, {
    hooks: {
      channelSessionState: (id) => (id === 'ch_2' ? 'archived' : 'none'),
      deleteChannel: async (id, opts) => {
        deleted.push([id, opts.actor])
        return ops.deleteChannelOp(store, { id, actor: opts.actor }).then((r) => (r.ok ? { ok: true, archived: true, filesRemoved: true } : r))
      },
    },
  })
  const list0 = await call('GET', '/channels')
  assert.deepEqual(list0.body.channels.map(c => c.builtin), ['conversation', 'machine'])
  assert.equal(list0.body.channels[0].pendingCount, 0)
  assert.ok(list0.body.channels[0].effectiveScriptMin > 0)
  assert.equal(list0.body.channels[0].effectiveQuietHours, null)
  assert.equal(list0.body.channels[0].effectiveWakeHours, list0.body.channels[0].effectivePendingHours)
  assert.equal(list0.body.channels[1].effectiveScriptMin, null)
  assert.equal(list0.body.channels[1].effectiveWakeHours, null)
  assert.ok(!('pending' in list0.body.channels[0]))
  const created = await call('POST', '/channels', { name: 'GitHub', icon: 'github', scripts: [{ argv: ['gh', 'pr', 'list'] }], tools: ['web_fetch'] })
  assert.equal(created.status, 200, JSON.stringify(created.body))
  assert.equal(created.body.id, 'ch_2')
  assert.equal(created.body.scripts[0].id, 'sc_1')
  const actual = (await call('GET', '/channels')).body.channels.find(c => c.id === created.body.id)
  assert.ok(actual.effectivePendingHours < actual.effectiveQuietHours)
  assert.equal(actual.effectiveWakeHours, actual.effectiveQuietHours)
  const bad = await call('POST', '/channels', { name: '', builtin: 'conversation' })
  assert.equal(bad.status, 400)
  assert.equal(bad.body.error.code, 'invalid-input')
  assert.ok(bad.body.error.details.errors.length >= 2)
  assert.equal(created.body.enabled, true)
  assert.equal(created.body.enabledBy, null)
  assert.deepEqual(created.body.session, { state: 'archived' })
  const upd = await call('PATCH', '/channels/ch_2', { enabled: false })
  assert.equal(upd.body.enabled, false)
  assert.equal(upd.body.enabledBy, 'user', 'a switch in the admin page is the user\'s')
  assert.equal((await call('PUT', '/channels/ch_404', { enabled: false })).status, 404)
  const builtin = await call('DELETE', '/channels/conversation')
  assert.equal(builtin.status, 400)
  assert.equal(builtin.body.error.code, 'builtin-channel')
  assert.deepEqual((await call('DELETE', '/channels/ch_2')).body, { ok: true, archived: true, filesRemoved: true })
  assert.deepEqual(deleted, [['conversation', 'ui'], ['ch_2', 'ui']], 'the built-in channel is refused by the delete itself')
  assert.equal((await call('DELETE', '/channels/ch_2')).status, 404)
  assert.equal((await call('GET', '/channels')).body.channels.length, 2)
  const log = (await call('GET', '/log?limit=2')).body
  assert.equal(log.items[0].action, 'delete')
  assert.equal(log.items[0].actor, 'ui')
  assert.equal(log.items[1].action, 'disable')
})

test('queue, close, tombstones, purge, usage, dev gating', async (t) => {
  const { call, store, config } = await setup(t)
  const a = (await devEvent(call, { title: 'Alpha task' })).body
  const b = (await devEvent(call, { title: 'Bravo item' })).body
  const c = (await devEvent(call, { title: 'Charlie thing', scope: 'w_ded' })).body
  const q = (await call('GET', '/queue')).body
  assert.deepEqual(q.global.map((e) => e.id), [a.id, b.id])
  assert.deepEqual(q.workspaces.w_ded.map((e) => e.id), [c.id])
  assert.deepEqual((await call('PUT', '/queue', { scope: 'global', eventIds: [b.id, a.id] })).body, { ok: true })
  assert.deepEqual(store.getState().lists.global, [b.id, a.id])
  assert.equal((await call('PUT', '/queue', { scope: 'global', eventIds: [b.id] })).body.error.code, 'missing-ids')
  assert.equal((await call('PUT', '/queue', { scope: 'w_nope', eventIds: [] })).status, 404)
  assert.equal((await call('PUT', '/queue', { scope: 5 })).status, 400)
  assert.equal((await call('POST', `/events/${a.id}/close`)).status, 200)
  assert.equal(store.getEvent(a.id).statusReason, 'closed-by-user')
  assert.equal(store.getState().feedbackQueue.length, 0, 'closing is not feedback')
  // similar titles are created normally now
  assert.equal((await devEvent(call, { title: 'Alpha task!' })).status, 200)
  // list-full (listCap 6) answers 409 with the current list
  for (let i = 0; i < 4; i++) assert.equal((await devEvent(call, { title: `fill ${i}` })).status, 200)
  const full = await devEvent(call, { title: 'one too many' })
  assert.equal(full.status, 409)
  assert.equal(full.body.error.code, 'list-full')
  assert.equal(full.body.error.details.list.length, 6)
  const badLink = await devEvent(call, { title: 'x', scope: 'w_ded', anchor: { externalId: 'q', url: 'javascript:alert(1)' } })
  assert.equal(badLink.status, 400)
  const ts = (await call('GET', '/tombstones?q=alpha')).body
  assert.equal(ts.total, 1)
  assert.equal((await call('GET', '/tombstones?limit=-1')).status, 400)
  assert.deepEqual((await call('POST', '/tombstones/purge', { before: NOW + 1 })).body, { removed: 1 })
  assert.equal((await call('POST', '/tombstones/purge', { before: 'x' })).status, 400)
  const usage = (await call('GET', '/usage')).body
  assert.equal(usage.days.length, 30)
  assert.equal(usage.days.at(-1).date, '2026-12-04')
  assert.deepEqual(usage.today, { ...usage.days.at(-1), limit: 13_000_000, resetsAt: Date.UTC(2026, 11, 5) })
  assert.equal(usage.today.used, 0)
  assert.equal(usage.resetsAt, usage.today.resetsAt)
  await config.update({ debug: false })
  assert.equal((await devEvent(call, { title: 'x' })).status, 404)
})

test('routing errors: 404, 405, body limit, handler exceptions', async (t) => {
  const { call, base } = await setup(t, { hooks: { listModels: async () => { throw new Error('kaboom') } } })
  assert.equal((await call('GET', '/nope')).status, 404)
  const m = await call('DELETE', '/items')
  assert.equal(m.status, 405)
  assert.equal(m.headers.get('allow'), 'GET')
  const big = await call('PUT', '/config', { x: 'y'.repeat(5000) })
  assert.equal(big.status, 413)
  assert.equal(big.body.error.code, 'payload-too-large')
  const boom = await call('GET', '/models')
  assert.equal(boom.status, 500)
  assert.deepEqual(boom.body, { error: { code: 'internal', message: 'Internal error' } })
  // outside prefix
  const outside = await fetch(base.replace(API_PREFIX, '/other'))
  assert.equal(outside.status, 404)
})

test('chunked oversized body without content-length is rejected', async (t) => {
  const { base } = await setup(t)
  const url = new URL(base + '/config')
  const status = await new Promise((resolve, reject) => {
    const req = http.request({ host: url.hostname, port: url.port, path: url.pathname, method: 'PUT', headers: { 'content-type': 'application/json', 'transfer-encoding': 'chunked' } }, (res) => {
      res.resume()
      resolve(res.statusCode)
    })
    req.on('error', (e) => (e.code === 'ECONNRESET' || e.code === 'EPIPE' ? resolve(413) : reject(e)))
    for (let i = 0; i < 10; i++) req.write('x'.repeat(1000))
    req.end()
  })
  assert.equal(status, 413)
})

/** Read SSE events from a stream until `count` events or timeout. */
async function readSse(res, count, timeoutMs = 2000) {
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  const events = []
  let comments = 0
  const deadline = Date.now() + timeoutMs
  while (events.length < count && Date.now() < deadline) {
    const { value, done } = await Promise.race([reader.read(), new Promise((r) => setTimeout(() => r({ value: undefined, done: false }), 50))])
    if (done) break
    if (value) buf += dec.decode(value, { stream: true })
    let i
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i)
      buf = buf.slice(i + 2)
      if (block.startsWith(':')) comments++
      const ev = /^event: (.+)$/m.exec(block)
      const data = /^data: (.+)$/m.exec(block)
      if (ev && data) events.push({ event: ev[1], data: JSON.parse(data[1]) })
    }
  }
  return { events, comments, reader }
}

test('SSE: initial event, change push, keep-alive, close cleanup', async (t) => {
  const { base, call, api, store } = await setup(t)
  const ac = new AbortController()
  const res = await fetch(base + '/stream', { signal: ac.signal })
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type'), /text\/event-stream/)
  const first = await readSse(res, 1)
  assert.deepEqual(first.events[0], { event: 'changed', data: { rev: store.getState().rev } })
  assert.equal(api.streamCount, 1)
  await devEvent(call, { title: 'push me' })
  const more = await readSse({ body: { getReader: () => first.reader } }, 1)
  assert.deepEqual(more.events[0], { event: 'changed', data: { rev: store.getState().rev } })
  await new Promise((r) => setTimeout(r, 80))
  const ka = await readSse({ body: { getReader: () => first.reader } }, 1, 100)
  assert.ok(ka.comments >= 1, 'keep-alive comment lines')
  first.reader.releaseLock()
  ac.abort()
  for (let i = 0; i < 50 && api.streamCount > 0; i++) await new Promise((r) => setTimeout(r, 10))
  assert.equal(api.streamCount, 0)
})

test('SSE: plugin close ends streams and refuses requests; client cap', async (t) => {
  const { base, api, call } = await setup(t, { deps: { maxSseClients: 1 } })
  const res = await fetch(base + '/stream')
  const r1 = await readSse(res, 1)
  assert.equal(r1.events.length, 1)
  const second = await call('GET', '/stream')
  assert.equal(second.status, 503)
  api.close()
  const { value, done } = await r1.reader.read().then(async (x) => (x.done ? x : r1.reader.read()))
  assert.ok(done || value === undefined)
  assert.equal(api.streamCount, 0)
  assert.equal((await call('GET', '/status')).status, 503)
})

test('requests wait for readiness', async (t) => {
  let resolve
  const ready = new Promise((r) => (resolve = r))
  const store = createStore({ backend: createMemoryBackend(), now: () => NOW })
  await store.load()
  const config = createConfigService({ backend: storeConfigBackend(store) })
  const { call } = await setup(t, { ready })
  const pending = call('GET', '/config')
  await new Promise((r) => setTimeout(r, 30))
  resolve({ store, config })
  const r = await pending
  assert.equal(r.status, 200)
  assert.equal(r.body.maxItems, 3)
})

test('main conversation missing: existing items are still returned; click and skip work; feedback is queued', async (t) => {
  const { call, store } = await setup(t, {
    deps: { facts: () => ({ mainState: 'archived' }) },
    hooks: { mainBinding: () => ({ sessionId: 's', state: 'archived' }) },
  })
  await call('PUT', '/config', { mainModel: { provider: 'p', model: 'm' }, channelModel: { provider: 'p', model: 'm' } })
  for (const title of ['A', 'B']) await ops.createEventOp(store, { input: { title, prompt: 'p', channelId: 'conversation' }, scope: 'global', config: { listCap: 6 } })
  const r = await call('GET', '/items?sessionId=session-x')
  assert.equal(r.body.state, 'unconfigured')
  assert.equal(r.body.problems[0].code, 'main-missing')
  assert.deepEqual(r.body.items.map((i) => i.title), ['A', 'B'])
  const [a, b] = r.body.items
  assert.equal((await call('POST', `/items/${a.id}/click`)).status, 200)
  assert.equal((await call('POST', `/items/${b.id}/skip`)).status, 200)
  assert.equal(store.getState().feedbackQueue.length, 2)
  assert.deepEqual((await call('GET', '/items')).body.items, [])
  const off = await setup(t, { config: { enabled: false } })
  await ops.createEventOp(off.store, { input: { title: 'C', prompt: 'p', channelId: 'conversation' }, scope: 'global', config: { listCap: 6 } })
  assert.deepEqual((await off.call('GET', '/items')).body.items, [], 'switched off: nothing shown')
})

test('command allowlist routes: list, add (source user), remove', async (t) => {
  const { call, store } = await setup(t)
  await ops.ensureBuiltinCliRulesOp(store)
  const list = await call('GET', '/cli-rules')
  assert.ok(list.body.rules.some((r) => r.id === 'b-git-read' && r.source === 'builtin' && r.reason))
  const add = await call('POST', '/cli-rules', { pattern: 'ls -l', reason: 'local listing' })
  assert.equal(add.status, 200, JSON.stringify(add.body))
  assert.equal(add.body.rule.source, 'user')
  for (const [pattern, reason, code] of [['.*', 'x', 'pattern-broad'], ['[', 'x', 'pattern-invalid'], [' ', 'x', 'pattern-empty'], ['x'.repeat(501), 'x', 'pattern-long'], ['ls', ' ', 'reason-empty']]) {
    const refused = await call('POST', '/cli-rules', { pattern, reason })
    assert.equal(refused.status, 400)
    assert.equal(refused.body.error.code, 'invalid-input')
    assert.equal(refused.body.error.details.reasonCode, code)
  }
  assert.deepEqual((await call('DELETE', `/cli-rules/${add.body.rule.id}`)).body, { ok: true })
  assert.equal((await call('DELETE', '/cli-rules/nope')).status, 404)
  const log = (await call('GET', '/log?limit=2')).body.items
  assert.equal(log[0].target, 'cli')
  assert.equal(log[0].actor, 'ui')
})

test('icon routes: cacheable JSON with ETag and 304; 404 stays no-store; missing data answers 404', async (t) => {
  const { loadIconAssets, brandSlugs } = await import('../host/icon-assets.js')
  const assets = loadIconAssets()
  const { call } = await setup(t, { deps: { icons: () => assets } })
  const slug = brandSlugs(assets)[0]
  const b = await call('GET', `/brand-icon/${slug}`)
  assert.equal(b.status, 200)
  assert.equal(b.body.slug, slug)
  assert.equal(b.headers.get('cache-control'), 'public, max-age=604800, immutable')
  const etag = `"${assets.brand.version}-${slug}"`
  assert.equal(b.headers.get('etag'), etag)
  assert.match(b.headers.get('content-type'), /application\/json/)
  const again = await call('GET', `/brand-icon/${slug}`, undefined, { 'if-none-match': etag })
  assert.equal(again.status, 304)
  const i = await call('GET', '/icon/mail')
  assert.equal(i.status, 200)
  assert.equal(i.body.key, 'mail')
  assert.ok(i.body.body.length > 0)
  assert.equal(i.headers.get('etag'), `"${assets.color.version}-mail"`)
  for (const p of ['/brand-icon/nope', '/icon/NOPE', '/icon/zz-unknown', `/icon/${'a'.repeat(65)}`]) {
    const r = await call('GET', p)
    assert.equal(r.status, 404, p)
    assert.equal(r.headers.get('cache-control'), 'no-store', p)
  }
  assert.equal((await call('GET', '/status')).headers.get('cache-control'), 'no-store', 'other routes unchanged')
})

test('icon routes without data answer 404', async (t) => {
  const { call } = await setup(t, { deps: { icons: () => ({ brand: null, color: null }) } })
  assert.equal((await call('GET', '/brand-icon/github')).status, 404)
  assert.equal((await call('GET', '/icon/1f4c5')).status, 404)
})

test('skip with a reason: no body or "skip" is a plain skip; "not-interested" is recorded on the tombstone and the feedback; anything else is 400', async (t) => {
  const { call, store } = await setup(t)
  for (const title of ['A', 'B', 'C']) assert.equal((await devEvent(call, { title, channelId: 'conversation' })).status, 200)
  const idOf = (title) => store.listEvents().find((e) => e.title === title).id
  const [a, b, c] = ['A', 'B', 'C'].map(idOf)
  assert.equal((await call('POST', `/items/${c}/skip`, { reason: 'bored' })).status, 400)
  assert.equal((await call('POST', `/items/${a}/skip`)).status, 200)
  assert.equal((await call('POST', `/items/${b}/skip`, { reason: 'not-interested' })).status, 200)
  assert.equal((await call('POST', `/items/${c}/skip`, { reason: 'skip' })).status, 200)
  assert.equal(store.getEvent(a).statusReason, null)
  assert.equal(store.getEvent(b).statusReason, 'not-interested')
  assert.equal(store.getEvent(b).status, 'skipped')
  assert.deepEqual(store.getState().feedbackQueue.map((f) => [f.eventId, f.kind, f.reason]), [[a, 'skipped', 'skip'], [b, 'skipped', 'not-interested'], [c, 'skipped', 'skip']])
})

test('i18n route: extra languages only, cacheable JSON with ETag / 304; unknown or missing → 404 no-store', async (t) => {
  const { mkdtempSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { createI18nAssets, i18nVersion } = await import('../host/i18n-assets.js')
  const dir = mkdtempSync(join(tmpdir(), 'td-i18n-'))
  const text = JSON.stringify({ 'app.name': 'Aufgaben', 'dock.region': 'Vorschläge' })
  writeFileSync(join(dir, 'de.json'), text)
  writeFileSync(join(dir, 'zh.json'), '{}')
  writeFileSync(join(dir, 'fr.json'), '[1]')
  const { call } = await setup(t, { deps: { i18n: createI18nAssets({ dir }) } })
  const r = await call('GET', '/i18n/de')
  assert.equal(r.status, 200)
  assert.equal(r.body.lang, 'de')
  assert.equal(r.body.dict['dock.region'], 'Vorschläge')
  assert.equal(r.body.version, i18nVersion(text))
  assert.equal(r.headers.get('cache-control'), 'public, max-age=604800, immutable')
  const etag = `"de-${i18nVersion(text)}"`
  assert.equal(r.headers.get('etag'), etag)
  assert.equal((await call('GET', '/i18n/de', undefined, { 'if-none-match': etag })).status, 304)
  for (const p of ['/i18n/zh', '/i18n/en', '/i18n/xx', '/i18n/es', '/i18n/fr', '/i18n/..%2Fpackage']) {
    const x = await call('GET', p)
    assert.equal(x.status, 404, p)
    assert.equal(x.headers.get('cache-control'), 'no-store', p)
  }
})
