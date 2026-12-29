import assert from 'node:assert/strict'
import { test } from 'node:test'
import { reviewGaps, expireOffer } from '../host/core/gaps.js'
import { DAY } from '../host/core/util.js'
import { createStore, createMemoryBackend } from '../host/store.js'
import * as ops from '../host/ops.js'

const now = DAY * 80
const ready = { id: 'gap_a', status: 'open', statusAt: now - 7 * DAY, what: 'source', sightings: [
  { sessionId: 's1', at: now - 7 * DAY, note: 'unavailable' },
  { sessionId: 's1', at: now - DAY, note: 'unavailable' },
  { sessionId: 's2', at: now, note: 'unavailable' },
] }

test('maturity requires enough recent sightings, distinct sessions and actual elapsed time', () => {
  const [a, b, c] = ready.sightings
  const gate = sightings => reviewGaps([{ ...ready, sightings }], now).length
  assert.equal(gate([a, c]), 0)
  assert.equal(gate([a, b, { ...c, sessionId: 's1' }]), 0)
  assert.equal(gate([{ ...a, at: a.at + 1 }, b, c]), 0)
  assert.equal(gate([c, b, a]), 1)
  assert.equal(gate([{ ...a, at: now - 60 * DAY }, b, c]), 1)
  assert.equal(gate([{ ...a, at: now - 60 * DAY - 1 }, b, c]), 0)
  for (const status of ['accepted', 'declined', 'resolved', 'dropped']) assert.deepEqual(reviewGaps([{ ...ready, status }], now), [])
})

test('cooldown starts when a card ends, not when it was offered or when expiry was observed', () => {
  const card = { ...ready, id: 'gap_b', status: 'offered', offeredAt: 0 }
  assert.equal(expireOffer(card, now), card)
  assert.deepEqual(reviewGaps([ready, card], now), [])
  const firstShownAt = now - 21 * DAY
  const ended = expireOffer({ ...card, firstShownAt }, now)
  assert.equal(ended.statusAt, now - 14 * DAY)
  assert.deepEqual(reviewGaps([ready, ended], now), [ready])
  assert.deepEqual(reviewGaps([ready, { ...ended, statusAt: ended.statusAt + 1 }], now), [])
  assert.deepEqual(reviewGaps([ready, { ...ready, status: 'dropped' }], now), [ready])
})

test('concurrent offers serialize; rejection cannot be overturned by another sighting or tool call', async () => {
  const store = createStore({ backend: createMemoryBackend({ gaps: [ready, { ...ready, id: 'gap_b' }] }), now: () => now })
  await store.load()
  const offer = { title: 'Source', detail: 'Details', prompt: 'Connect' }
  const results = await Promise.all(['gap_a', 'gap_b'].map(gapId => ops.setGapOp(store, { gapId, offer })))
  assert.deepEqual(results.map(r => r.ok), [true, false])
  assert.equal(store.getState().rev, 1)
  await ops.respondGapOp(store, ready.id, 'dismiss')
  assert.equal((await ops.noteGapOp(store, { gapId: ready.id, what: 'source', sessionId: 's3', note: 'again' })).ok, false)
  assert.equal((await ops.setGapOp(store, { gapId: ready.id, offer })).ok, false)
  assert.equal((await ops.setGapOp(store, { gapId: 'gap_b', offer })).ok, false)
  assert.equal(store.getGap(ready.id).status, 'declined')
  assert.equal(store.getState().rev, 2)
})
