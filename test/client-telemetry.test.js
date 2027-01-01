import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createFeedStore } from '../client/src/api/feed-store.js'
import { createObservations, delayBucket, editCounts, observedFeed } from '../client/src/dock/telemetry.js'

function setup(ctx) {
  ctx.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const win = new EventTarget()
  const doc = Object.assign(new EventTarget(), { defaultView: win, hidden: false, hasFocus: () => true, baseURI: 'https://local.invalid/' })
  const node = { ownerDocument: doc, isConnected: true, closest: () => null }
  const posts = [], listeners = new Set()
  let pendingSubmissions = [{ requestId: 'old', get text() { throw Error('old message') } }]
  const observations = createObservations(id => {
    assert.equal(id, 'target')
    return { getSnapshot: () => ({ pendingSubmissions }), subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) } }
  })
  let observe
  const mocks = { document: doc, window: win, fetch: async (url, opts) => {
    posts.push([url.pathname, opts.body && JSON.parse(opts.body)])
    return { ok: true, text: async () => '{}' }
  }, IntersectionObserver: class {
    constructor(cb) { observe = ratio => cb([{ intersectionRatio: ratio, boundingClientRect: { width: 10, height: 10 } }]) }
    observe() {}
    disconnect() {}
  } }
  win.IntersectionObserver = mocks.IntersectionObserver
  delete mocks.IntersectionObserver
  for (const [k, v] of Object.entries(mocks)) {
    const saved = globalThis[k]
    globalThis[k] = v
    ctx.after(() => { if (saved === undefined) delete globalThis[k]; else globalThis[k] = saved })
  }
  observations.setLevel(2)
  return { observations, node, win, doc, posts, listeners, expose: r => observe(r), tick: ms => ctx.mock.timers.tick(ms),
    send(submission) { if (submission) pendingSubmissions = [...pendingSubmissions, submission]; for (const fn of listeners) fn() } }
}

test('点击来源取跳转前页面；未加载不猜，落地失败不报', async ctx => {
  const { posts } = setup(ctx)
  const snap = { openState: 'open', blank: true }
  const store = createFeedStore({ sessionFor: () => ({ getSnapshot: () => snap }) })
  await store.clickAfter('a', 's', async () => { snap.blank = false; return true })
  await store.markClicked('b', 's')
  snap.openState = 'loading'
  await store.markClicked('c', 's')
  await store.clickAfter('d', 's', async () => false)
  assert.deepEqual(posts.map(([, body]) => body), [{ page: 'new' }, { page: 'existing' }, undefined])
  store.dispose()
})

test('exposure requires continuous 50% visibility for a foreground second; once per item', ctx => {
  const { observations, node, doc, posts, expose, tick } = setup(ctx)
  observations.watch(node, 'a/b')
  expose(0.5); tick(900); expose(0.49); tick(2000); expose(1); tick(900)
  doc.hidden = true; doc.dispatchEvent(new Event('visibilitychange')); tick(5000)
  doc.hidden = false; doc.dispatchEvent(new Event('visibilitychange')); tick(999)
  assert.deepEqual(posts, [])
  tick(1); observations.watch(node, 'a/b'); tick(1000)
  const stop = observations.watch(node, 'other'); expose(1); stop(); tick(2000)
  assert.deepEqual(posts, [['/task-discovery/api/items/a%2Fb/observe', { action: 'seen' }]])
})

test('exposure uses the owner window, checks focus and connection, and re-arms at local midnight', ctx => {
  const { observations, node, win, doc, expose, posts, tick } = setup(ctx)
  ctx.mock.timers.setTime(new Date(2026, 9, 1, 23, 59, 55).getTime())
  const stop = observations.watch(node, 'overnight')
  doc.hasFocus = () => false
  expose(1); tick(1000)
  doc.hasFocus = () => true
  win.dispatchEvent(new Event('focus')); node.isConnected = false; tick(1000)
  assert.equal(posts.length, 0)
  node.isConnected = true; expose(0.5); tick(1000)
  assert.equal(posts.length, 1)
  tick(2000); tick(999); assert.equal(posts.length, 1)
  tick(1); assert.equal(posts.length, 2)
  stop(); expose(1); tick(1000); assert.equal(posts.length, 2)
})

test('detail time counts only foreground portal exposure, accumulating across openings', ctx => {
  const { observations, node, win, posts, expose, tick } = setup(ctx)
  const stop = observations.detail(node, node, 'a')
  expose(0); tick(2000); assert.deepEqual(posts, [])
  expose(1); tick(700); stop(); tick(10000)
  observations.detail(node, node, 'a'); expose(1); tick(200)
  win.dispatchEvent(new Event('blur')); tick(8000); win.dispatchEvent(new Event('focus'))
  tick(99); assert.equal(posts.length, 1)
  tick(1); tick(2000); tick(7000)
  assert.deepEqual(posts.map(([, body]) => body), ['lt_1s', '1_3s', '3_10s', 'gte_10s'].map(detail_time => ({ action: 'detail', detail_time })))
})

test('all levels keep local feedback, never samples, Star or offers; off stops only detail', ctx => {
  const { observations, node, expose, tick, posts, listeners, send } = setup(ctx)
  const items = [{ id: 'real' }, { sample: true }, { projectStar: true }, { offerId: 'offer' }]
  for (const telemetryLevel of [undefined, 1, 2, 3]) {
    const feed = observedFeed({ data: { telemetryLevel }, items }, observations)
    assert.deepEqual(feed.items.map(i => !!i.observations), [true, false, false, false])
  }
  observations.watch(node, 'a'); expose(1)
  observations.clicked('a', 'draft')('target')
  observations.detail(node, node, 'a')
  observations.setLevel(1); tick(2000)
  assert.equal(observations.detail(node, node, 'a'), undefined)
  send({ requestId: 'new', text: 'draft' })
  observations.clicked('b', 'draft')('target')
  send({ requestId: 'new2', text: 'draft!' })
  assert.deepEqual(posts.map(([, body]) => body.action), ['seen', 'sent', 'sent'])
  assert.equal(posts[2][1].sent_chars_added, 1)
  observations.clicked('c', 'draft')('target'); observations.dispose()
  assert.equal(listeners.size, 0)
})

test('a mounted item requalifies once per local calendar day without remounting', ctx => {
  const { observations, node, expose, tick, posts } = setup(ctx)
  ctx.mock.timers.setTime(new Date(2026, 9, 24, 23, 59, 57).getTime())
  observations.setLevel(1)
  observations.watch(node, 'a'); expose(1); tick(1000)
  observations.watch(node, 'a'); expose(1); tick(1000)
  assert.equal(posts.length, 1)
  tick(1000); tick(999); assert.equal(posts.length, 1)
  tick(1); assert.equal(posts.length, 2)
  observations.dispose()
})

test('next send has no deadline; only the bucket and edit counts reach the Host', ctx => {
  const { observations, send, posts, tick } = setup(ctx)
  const landed = observations.clicked('x', '私密😀一')
  tick(150000); landed('target'); send(); tick(86400000)
  assert.deepEqual(posts, [])
  send({ requestId: 'new', text: '私密二😀三' }); send({ requestId: 'again', text: 'private' })
  assert.deepEqual(posts, [['/task-discovery/api/items/x/observe', { action: 'sent', sent: true, sent_delay: 'gte_5m', sent_chars_added: 2, sent_chars_removed: 1 }]])
  observations.clicked('unknown', 'text')('target'); send({ requestId: 'unknown' })
  assert.deepEqual(posts[1][1], { action: 'sent', sent: true, sent_delay: 'lt_30s' })
})

test('reconciled inbox: ignore remote and moving echoes, report only the next local edit', ctx => {
  const { posts } = setup(ctx)
  const inbox = { queue: [{ requestId: 'old' }], admitting: [], steering: [] }
  let changed
  const observations = createObservations(() => ({
    getSnapshot: () => ({ inbox }),
    subscribe(fn) { changed = fn; return () => { changed = null } },
  }))
  observations.clicked('a', 'abc')('A')
  inbox.admitting.push(inbox.queue.pop())
  inbox.queue.push({ source: { kind: 'user', rpcId: 'remote' } })
  changed()
  assert.deepEqual(posts, [])
  inbox.steering.push({ requestId: 'local', text: 'abcd' })
  changed()
  assert.equal(changed, null)
  assert.deepEqual(posts, [['/task-discovery/api/items/a/observe', { action: 'sent', sent: true, sent_delay: 'lt_30s', sent_chars_added: 1, sent_chars_removed: 0 }]])
  observations.dispose()
})

test('one send ends only its own watch; independent drafts each report exactly once', ctx => {
  const { posts, tick } = setup(ctx)
  const listeners = new Map(), pending = new Map()
  const observations = createObservations(id => ({
    getSnapshot: () => ({ pendingSubmissions: pending.get(id) ?? [] }),
    subscribe(fn) { listeners.set(id, fn); return () => listeners.delete(id) },
  }))
  observations.clicked('a', 'abc')('A')
  observations.clicked('b', 'xyz')('B')
  pending.set('A', [{ requestId: '1', text: 'abcd' }]); listeners.get('A')()
  assert.deepEqual([...listeners.keys()], ['B'])
  tick(31000)
  pending.set('B', [{ requestId: '2', text: 'xz' }]); listeners.get('B')()
  assert.equal(listeners.size, 0)
  assert.deepEqual(posts, [
    ['/task-discovery/api/items/a/observe', { action: 'sent', sent: true, sent_delay: 'lt_30s', sent_chars_added: 1, sent_chars_removed: 0 }],
    ['/task-discovery/api/items/b/observe', { action: 'sent', sent: true, sent_delay: '30s_2m', sent_chars_added: 0, sent_chars_removed: 1 }],
  ])
  observations.dispose()
})

test('replacement and page exit keep the old click unsent', ctx => {
  const { observations, win, send, posts, listeners } = setup(ctx)
  observations.clicked('a', 'draft')('target'); observations.replaced('target')
  observations.clicked('b', 'draft')('target'); win.dispatchEvent(new Event('pagehide'))
  assert.equal(listeners.size, 0)
  observations.clicked('c', 'draft')('target'); observations.clicked('d', 'draft')('target')
  send({ requestId: 'new', text: 'draft' })
  assert.deepEqual(posts, [['/task-discovery/api/items/d/observe', { action: 'sent', sent: true, sent_delay: 'lt_30s', sent_chars_added: 0, sent_chars_removed: 0 }]])
})

test('direct title links only observe the action; no destination, click, or draft watch', ctx => {
  const { observations, posts, listeners } = setup(ctx)
  observations.linkClick('a/b')
  observations.setLevel(1)
  observations.linkClick('off')
  assert.deepEqual(posts, ['a%2Fb', 'off'].map(id => [`/task-discovery/api/items/${id}/observe`, { action: 'link_click' }]))
  assert.equal(listeners.size, 0)
})

test('delay bucket boundaries and Unicode insertions and deletions', () => {
  assert.deepEqual([29999, 30000, 119999, 120000, 299999, 300000].map(delayBucket), ['lt_30s', '30s_2m', '30s_2m', '2_5m', '2_5m', 'gte_5m'])
  assert.deepEqual(editCounts('😀abc你好', 'abc你啊好'), { sent_chars_added: 1, sent_chars_removed: 1 })
  assert.deepEqual(editCounts('abc', ''), { sent_chars_added: 0, sent_chars_removed: 3 })
  assert.deepEqual(editCounts('abc', undefined), {})
})
