// clickAfter (feed-store): a pushed item is only "clicked" once its prompt landed in a composer.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createFeedStore } from '../client/src/api/feed-store.js'

const items = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }]

/** Store with one subscribed source over a fake Host; `posts` records the click/skip reports. */
async function setup() {
  const posts = []
  const realFetch = globalThis.fetch
  const realDocument = globalThis.document
  globalThis.document = { baseURI: 'http://host.test/', visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }
  globalThis.fetch = async (url, init) => {
    const path = new URL(url).pathname
    const body = (data) => ({ ok: true, status: 200, text: async () => JSON.stringify(data) })
    if (init.method === 'POST') {
      posts.push(path)
      return body({ ok: true })
    }
    return body({ state: 'ok', problems: [], rev: 1, max: 3, items })
  }
  const store = createFeedStore()
  const source = store.sourceFor('s1')
  const unsubscribe = source.subscribe(() => {})
  for (let i = 0; i < 50 && source.getSnapshot().status !== 'ready'; i += 1) await new Promise(r => setTimeout(r, 5))
  const ids = () => source.getSnapshot().items.map(i => i.id)
  const teardown = () => {
    unsubscribe()
    store.dispose()
    globalThis.fetch = realFetch
    globalThis.document = realDocument
  }
  return { store, ids, posts, teardown }
}

test('clickAfter: hidden while the work runs, reported once it succeeds, stays hidden', async () => {
  const { store, ids, posts, teardown } = await setup()
  try {
    assert.deepEqual(ids(), ['a', 'b'])
    let release
    const pending = store.clickAfter('a', 's1', () => new Promise(r => { release = r }))
    assert.deepEqual(ids(), ['b'], 'hidden during the wait, so a second click cannot start another conversation')
    assert.deepEqual(posts, [], 'nothing reported yet')
    release(true)
    assert.equal(await pending, true)
    assert.deepEqual(posts, ['/task-discovery/api/items/a/click'])
    assert.deepEqual(ids(), ['b'])
  } finally { teardown() }
})

test('clickAfter: a failed or throwing work shows the entry again and reports nothing', async () => {
  const { store, ids, posts, teardown } = await setup()
  try {
    assert.equal(await store.clickAfter('a', 's1', async () => false), false)
    assert.deepEqual(ids(), ['a', 'b'])
    assert.equal(await store.clickAfter('b', 's1', async () => { throw new Error('boom') }), false)
    assert.deepEqual(ids(), ['a', 'b'])
    assert.deepEqual(posts, [])
  } finally { teardown() }
})
