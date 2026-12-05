import { test } from 'node:test'
import assert from 'node:assert/strict'
import { backoffDelay, isStale, normalizeItemsResponse, shouldAccept, visibleItems } from '../client/src/api/feed-state.js'

const item = (id, extra = {}) => ({ id, title: `t-${id}`, prompt: `p-${id}`, icon: 'mail', channelName: 'Mail', verifiedAt: 1, ...extra })

test('normalize keeps valid fields and drops malformed items', () => {
  const data = normalizeItemsResponse({
    state: 'ok', problems: [], rev: 7, max: 3,
    items: [item('a', { url: 'https://x.test/1' }), { id: 5 }, null, item('b', { title: 'see [x](https://x.test)' })],
  })
  assert.equal(data.state, 'ok')
  assert.equal(data.rev, 7)
  assert.deepEqual(data.items.map(i => i.id), ['a', 'b'])
  // REVISION-4: no separate link field; links live in the title only.
  assert.equal('url' in data.items[0], false)
  assert.equal(data.items[1].title, 'see [x](https://x.test)')
})

test('normalize defaults garbage to an error state', () => {
  const data = normalizeItemsResponse('nope')
  assert.equal(data.state, 'error')
  assert.deepEqual(data.items, [])
  assert.equal(data.rev, 0)
})

test('normalize keeps problems with a code', () => {
  const data = normalizeItemsResponse({ state: 'unconfigured', problems: [{ code: 'no-main-model' }, { message: 'x' }], rev: 1, max: 3, items: [] })
  assert.deepEqual(data.problems, [{ code: 'no-main-model', message: '' }])
})

test('older revs never replace newer data', () => {
  assert.equal(shouldAccept(null, { rev: 0 }), true)
  assert.equal(shouldAccept({ rev: 5 }, { rev: 4 }), false)
  assert.equal(shouldAccept({ rev: 5 }, { rev: 5 }), true)
  assert.equal(shouldAccept({ rev: 5 }, { rev: 6 }), true)
})

test('staleness follows the announced rev', () => {
  assert.equal(isStale(null, 0), true)
  assert.equal(isStale({ rev: 3 }, 3), false)
  assert.equal(isStale({ rev: 3 }, 4), true)
})

test('visible items skip hidden ids and cap at three and at max', () => {
  const data = normalizeItemsResponse({ state: 'ok', problems: [], rev: 1, max: 5, items: ['a', 'b', 'c', 'd', 'e'].map(id => item(id)) })
  assert.deepEqual(visibleItems(data, new Set()).map(i => i.id), ['a', 'b', 'c'])
  assert.deepEqual(visibleItems(data, new Set(['a', 'c'])).map(i => i.id), ['b', 'd', 'e'])
  const two = { ...data, max: 2 }
  assert.deepEqual(visibleItems(two, new Set()).map(i => i.id), ['a', 'b'])
  // REVISION-3 §9: unconfigured / error still show the items the Host returns; disabled shows none.
  assert.equal(visibleItems({ ...data, state: 'unconfigured' }, new Set()).length, 3)
  assert.equal(visibleItems({ ...data, state: 'error' }, new Set()).length, 3)
  assert.deepEqual(visibleItems({ ...data, state: 'disabled' }, new Set()), [])
  assert.deepEqual(visibleItems(null, new Set()), [])
})

test('backoff doubles and caps', () => {
  assert.equal(backoffDelay(1, 5000, 300000), 5000)
  assert.equal(backoffDelay(2, 5000, 300000), 10000)
  assert.equal(backoffDelay(10, 5000, 300000), 300000)
})
