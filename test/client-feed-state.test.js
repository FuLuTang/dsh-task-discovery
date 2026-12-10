import { test } from 'node:test'
import assert from 'node:assert/strict'
import { backoffDelay, isStale, shouldAccept, visibleItems } from '../client/src/api/feed-state.js'

const item = (id, extra = {}) => ({ id, title: `t-${id}`, prompt: `p-${id}`, icon: 'mail', channelName: 'Mail', verifiedAt: 1, ...extra })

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
  const data = { state: 'ok', problems: [], rev: 1, max: 5, items: ['a', 'b', 'c', 'd', 'e'].map(id => item(id)) }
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
