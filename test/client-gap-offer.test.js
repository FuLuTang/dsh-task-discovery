import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createFeedStore, reportOfferShown } from '../client/src/api/feed-store.js'
import { withDockExtra } from '../client/src/dock/star.js'
import { planSuggestionStrip } from '../client/src/dock/row-layout.js'
import { watchOfferShown } from '../client/src/dock/offer-visibility.js'

const offer = { id: 'tool/a', title: 'Connect?', detail: 'Details', prompt: 'Help me connect' }
const items = [{ id: 'a' }, { id: 'b' }]
const data = { state: 'ok', rev: 1, max: 3, items }
const feed = { status: 'ready', data, items, offer }
const t = key => key

test('gap: takes the spare slot before Star and never forces real suggestions to fold', () => {
  for (const due of [true, false]) {
    const row = withDockExtra(feed, due, t).items
    assert.deepEqual(row.slice(0, -1), items)
    assert.equal(row.at(-1).offerId, offer.id)
    assert.equal(row.at(-1).scope, 'global')
    const measured = { naturals: [270, 270, 280], actions: [20, 20, 20], minWidth: 240, moreWidth: 65 }
    assert.deepEqual(planSuggestionStrip(row, measured, 560, 8).items, items)
    const tight = planSuggestionStrip(row, measured, 750, 8)
    assert.deepEqual(tight.items, items)
    assert.deepEqual(tight.plan.widths, [270, 270])
    assert.equal(tight.plan.hidden, 0)
    assert.equal(planSuggestionStrip(row, measured, 870, 8).items, row)
  }
  for (const patch of [{ items: [] }, { data: { ...data, max: 2 } }, { data: { ...data, state: 'disabled' } }, { status: 'loading' }, { offer: undefined }]) {
    const input = { ...feed, ...patch }
    assert.equal(withDockExtra(input, true, t), input)
  }
  assert.ok(withDockExtra({ ...feed, offer: null }, true, t).items.at(-1).projectStar)
})

const tick = () => new Promise(resolve => setImmediate(resolve))
async function setup(ctx, fail) {
  const { fetch, document } = globalThis
  const calls = []
  globalThis.document = { baseURI: 'http://host.test/', visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }
  globalThis.fetch = async (url, init) => {
    const path = url.pathname
    if (!path.endsWith('/items')) {
      calls.push([init.method, path, init.body && JSON.parse(init.body)])
      if (init.method === fail) throw Error('offline')
    }
    return new Response(JSON.stringify(path.endsWith('/items') ? data : init.method === 'GET' ? { offer } : { ok: true }))
  }
  const store = createFeedStore()
  const source = store.sourceFor('session')
  const unsubscribe = source.subscribe(() => {})
  ctx.after(() => {
    unsubscribe()
    store.dispose()
    Object.assign(globalThis, { fetch, document })
  })
  await tick()
  assert.deepEqual(calls, [['GET', '/task-discovery/api/gap-offer', undefined]])
  return { store, source, calls }
}

for (const action of ['open', 'dismiss', 'not-interested']) {
  test(`gap: ${action} reports once and never uses event feedback`, async ctx => {
    const { store, source, calls } = await setup(ctx)
    assert.deepEqual(source.getSnapshot().offer, offer)
    const drafts = []
    const open = text => { drafts.push(text); return true }
    const pending = store.finishOffer(offer.id, action, open)
    if (action === 'open') {
      assert.equal(calls.length, 1, 'no acceptance before draft confirmation')
      void store.finishOffer(offer.id, action, open)
    } else assert.equal(source.getSnapshot().offer, undefined)
    await pending
    assert.equal(source.getSnapshot().offer, undefined)
    await store.finishOffer(offer.id, action, open)
    assert.deepEqual(calls.slice(1), [['POST', '/task-discovery/api/gap-offer/tool%2Fa', { action }]])
    assert.deepEqual(drafts, action === 'open' ? [offer.prompt] : [])
    store.refreshAll()
    await tick()
    assert.equal(calls.length, 3)
    assert.equal(source.getSnapshot().offer, null)
    assert.deepEqual(source.getSnapshot().items, items)
  })
}

test('gap: failed navigation or draft keeps the card available without acceptance', async ctx => {
  const { store, source, calls } = await setup(ctx)
  for (const open of [async () => false, async () => { throw Error('navigation failed') }]) {
    await store.finishOffer(offer.id, 'open', open)
    assert.deepEqual(source.getSnapshot().offer, offer)
    assert.equal(calls.length, 1)
  }
  await store.finishOffer(offer.id, 'open', async () => true)
  assert.equal(calls[1][2].action, 'open')
})

test('gap: measurement copies and offscreen cards do not report shown', async ctx => {
  const { calls } = await setup(ctx)
  let intersect, disconnected = 0
  class Observer {
    constructor(cb) { intersect = ratio => cb([{ intersectionRatio: ratio }]) }
    observe() {}
    disconnect() { disconnected++ }
    takeRecords() { return [] }
  }
  const doc = Object.assign(new EventTarget(), { defaultView: { IntersectionObserver: Observer } })
  const node = { ownerDocument: doc, isConnected: true, closest: () => null }
  watchOfferShown(node, 'measured', true, false)
  assert.equal(intersect, undefined)
  assert.equal(calls.length, 1)
  const stop = watchOfferShown(node, 'measured', false, false)
  intersect(0)
  node.closest = () => ({})
  intersect(1)
  node.closest = () => null
  assert.equal(calls.length, 1)
  doc.hidden = true
  intersect(0.001)
  assert.equal(calls.length, 1)
  doc.hidden = false
  doc.dispatchEvent(new Event('visibilitychange'))
  stop(); intersect(1)
  assert.equal(disconnected, 1)
  assert.deepEqual(calls.slice(1), [['POST', '/task-discovery/api/gap-offer/measured', { action: 'shown' }]])
})

test('gap: GET failure leaves real suggestions intact', async ctx => {
  const { source } = await setup(ctx, 'GET')
  assert.equal(source.getSnapshot().offer, null)
  assert.deepEqual(source.getSnapshot().items, items)
})

test('gap: shown is explicit and once per id; failed POSTs are silent', async ctx => {
  const { calls, store } = await setup(ctx, 'POST')
  reportOfferShown(offer.id)
  reportOfferShown(offer.id)
  let opened = false
  await store.finishOffer(offer.id, 'open', () => { opened = true; return true })
  assert.equal(opened, true)
  assert.deepEqual(calls.slice(1), ['shown', 'open'].map(action => ['POST', '/task-discovery/api/gap-offer/tool%2Fa', { action }]))
})
