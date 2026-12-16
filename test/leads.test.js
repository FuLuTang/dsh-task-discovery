import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  LEAD_ACTIVE_MAX, LEAD_DONE_KEEP, LEAD_LIMITS, LEAD_STATUSES, clipResult, createLead, openLeadRefs, pruneLeads, setLeadEventId, transitionLead, validateLeadInput,
} from '../host/core/leads.js'

const T0 = Date.UTC(2026, 11, 16, 9)
const input = (over = {}) => ({ question: 'Does repo A call the API that repo B removed?', why: 'B dropped it in v2', materials: '~/a, ~/b', from: { kind: 'main' }, ...over })

/** @returns {import('../host/core/types.js').TdLead} */
function lead(id, over = {}) {
  return { id, question: `q ${id}`, why: '', materials: '', from: { kind: 'main' }, createdAt: T0, status: 'open', statusAt: T0, result: null, eventId: null, checks: 0, ...over }
}

test('validateLeadInput: required question, limits after trim, optional why and materials, origin shapes', () => {
  const ok = validateLeadInput({ question: '  Why?  ', from: { kind: 'channel', channelId: 'ch_a' } })
  assert.deepEqual(ok, { ok: true, value: { question: 'Why?', why: '', materials: '', from: { kind: 'channel', channelId: 'ch_a' } } })
  assert.deepEqual(validateLeadInput(input({ why: '  w ', materials: ' m ' })).value, { question: input().question, why: 'w', materials: 'm', from: { kind: 'main' } })
  for (const bad of [null, [], 'x', {}, input({ question: '' }), input({ question: '   ' }), input({ question: 5 })]) {
    const r = validateLeadInput(bad)
    assert.equal(r.ok, false)
    assert.equal(r.code, 'invalid-input')
  }
  // limits: exactly at the limit passes, one over fails; surrounding spaces do not count
  assert.ok(validateLeadInput(input({ question: 'q'.repeat(LEAD_LIMITS.question) })).ok)
  assert.ok(validateLeadInput(input({ question: ` ${'q'.repeat(LEAD_LIMITS.question)} ` })).ok)
  assert.equal(validateLeadInput(input({ question: 'q'.repeat(LEAD_LIMITS.question + 1) })).ok, false)
  assert.ok(validateLeadInput(input({ why: 'w'.repeat(LEAD_LIMITS.why) })).ok)
  assert.equal(validateLeadInput(input({ why: 'w'.repeat(LEAD_LIMITS.why + 1) })).ok, false)
  assert.ok(validateLeadInput(input({ materials: 'm'.repeat(LEAD_LIMITS.materials) })).ok)
  assert.equal(validateLeadInput(input({ materials: 'm'.repeat(LEAD_LIMITS.materials + 1) })).ok, false)
  assert.equal(validateLeadInput(input({ why: 3 })).ok, false)
  for (const from of [undefined, null, 'main', {}, { kind: 'other' }, { kind: 'channel' }, { kind: 'channel', channelId: '' }]) {
    assert.equal(validateLeadInput(input({ from })).ok, false, JSON.stringify(from))
  }
  // a main origin carries nothing else
  assert.deepEqual(validateLeadInput(input({ from: { kind: 'main', channelId: 'x' } })).value.from, { kind: 'main' })
})

test('createLead: new lead is open with zero checks; id and time come from the caller', () => {
  const r = createLead({ input: input(), leads: [], now: T0, id: 'ld_000000000001' })
  assert.deepEqual(r, { ok: true, lead: { id: 'ld_000000000001', question: input().question, why: 'B dropped it in v2', materials: '~/a, ~/b', from: { kind: 'main' }, createdAt: T0, status: 'open', statusAt: T0, result: null, eventId: null, checks: 0 } })
  assert.deepEqual(createLead({ input: null, leads: [], now: T0, id: 'x' }).code, 'invalid-input')
})

test('createLead: open + checking count towards the cap; a full pool returns the open leads; done leads do not count', () => {
  const active = Array.from({ length: LEAD_ACTIVE_MAX }, (_, i) => lead(`a${i}`, { status: i % 3 === 0 ? 'checking' : 'open' }))
  const full = createLead({ input: input(), leads: active, now: T0, id: 'new' })
  assert.equal(full.ok, false)
  assert.equal(full.code, 'list-full')
  assert.deepEqual(full.list, active.filter((l) => l.status === 'open').map((l) => ({ id: l.id, question: l.question })))
  assert.ok(full.list.length < LEAD_ACTIVE_MAX, 'checking leads are not offered')
  // one below the cap still has room
  assert.ok(createLead({ input: input(), leads: active.slice(1), now: T0, id: 'new' }).ok)
  // done leads of every kind do not use room
  const done = ['found', 'nothing', 'dropped'].map((status, i) => lead(`d${i}`, { status }))
  assert.ok(createLead({ input: input(), leads: [...active.slice(1), ...done], now: T0, id: 'new' }).ok)
  // an invalid input is reported before the pool is looked at
  assert.equal(createLead({ input: {}, leads: active, now: T0, id: 'new' }).code, 'invalid-input')
  assert.deepEqual(openLeadRefs([lead('a'), lead('b', { status: 'checking' }), lead('c', { status: 'found' })]), [{ id: 'a', question: 'q a' }])
})

test('transitionLead: the allowed moves, with times and check counts', () => {
  const T1 = T0 + 1000
  const checking = transitionLead({ lead: lead('a'), to: 'checking', now: T1 })
  assert.deepEqual(checking.lead, { ...lead('a'), status: 'checking', statusAt: T1 })
  assert.equal(checking.lead.checks, 0, 'starting a check does not count it')

  const found = transitionLead({ lead: checking.lead, to: 'found', result: '  A calls it in api.js:12  ', now: T1 + 1 })
  assert.deepEqual([found.lead.status, found.lead.statusAt, found.lead.result, found.lead.checks], ['found', T1 + 1, 'A calls it in api.js:12', 1])

  const nothing = transitionLead({ lead: checking.lead, to: 'nothing', result: 'no call found', now: T1 + 1 })
  assert.deepEqual([nothing.lead.status, nothing.lead.result, nothing.lead.checks], ['nothing', 'no call found', 1])

  // a check that did not run goes back to open: no count, no result
  const back = transitionLead({ lead: checking.lead, to: 'open', now: T1 + 2 })
  assert.deepEqual([back.lead.status, back.lead.statusAt, back.lead.checks, back.lead.result], ['open', T1 + 2, 0, null])

  const dropped = transitionLead({ lead: lead('a'), to: 'dropped', now: T1 })
  assert.equal(dropped.lead.status, 'dropped')

  // nothing can be checked again; the old result stays as context and the next finish counts again
  const reopened = transitionLead({ lead: nothing.lead, to: 'open', now: T1 + 3 })
  assert.deepEqual([reopened.lead.status, reopened.lead.result, reopened.lead.checks], ['open', 'no call found', 1])
  const again = transitionLead({ lead: transitionLead({ lead: reopened.lead, to: 'checking', now: T1 + 4 }).lead, to: 'found', result: 'now it does', now: T1 + 5 })
  assert.deepEqual([again.lead.result, again.lead.checks], ['now it does', 2])

  // the input lead is not changed
  assert.equal(checking.lead !== lead('a'), true)
  const src = lead('b')
  transitionLead({ lead: src, to: 'dropped', now: T1 })
  assert.deepEqual(src, lead('b'))
})

test('transitionLead: every other move is an invalid-transition naming the current status', () => {
  const allowed = new Set(['open>checking', 'open>dropped', 'checking>found', 'checking>nothing', 'checking>open', 'nothing>open'])
  let rejected = 0
  for (const from of LEAD_STATUSES) {
    for (const to of LEAD_STATUSES) {
      const r = transitionLead({ lead: lead('a', { status: from }), to, result: 'r', now: T0 + 1 })
      if (allowed.has(`${from}>${to}`)) assert.equal(r.ok, true, `${from}>${to}`)
      else {
        assert.deepEqual(r, { ok: false, code: 'invalid-transition', status: from }, `${from}>${to}`)
        rejected++
      }
    }
  }
  assert.equal(rejected, 25 - allowed.size)
  // found and dropped are final; an unknown target is no move either
  for (const status of ['found', 'dropped']) for (const to of LEAD_STATUSES) assert.equal(transitionLead({ lead: lead('a', { status }), to, result: 'r', now: T0 }).ok, false)
  assert.equal(transitionLead({ lead: lead('a'), to: /** @type {any} */ ('bogus'), now: T0 }).code, 'invalid-transition')
})

test('transitionLead: found and nothing need a result; long results are cut and marked', () => {
  const checking = lead('a', { status: 'checking' })
  for (const to of /** @type {const} */ (['found', 'nothing'])) {
    for (const result of [undefined, '', '  ', 5]) {
      const r = transitionLead({ lead: checking, to, result: /** @type {any} */ (result), now: T0 })
      assert.equal(r.ok, false)
      assert.equal(r.code, 'invalid-input')
    }
  }
  // an illegal move is reported as such even without a result
  assert.equal(transitionLead({ lead: lead('a'), to: 'found', now: T0 }).code, 'invalid-transition')

  const exact = 'r'.repeat(LEAD_LIMITS.result)
  assert.equal(transitionLead({ lead: checking, to: 'found', result: exact, now: T0 }).lead.result, exact)
  const long = 'r'.repeat(LEAD_LIMITS.result + 123)
  const cut = transitionLead({ lead: checking, to: 'found', result: long, now: T0 }).lead.result
  assert.ok(cut.startsWith(exact))
  assert.match(cut, /\[… truncated: 123 more characters\]$/)
  assert.equal(clipResult('short'), 'short')
})

test('setLeadEventId: needs a non-empty string, keeps everything else', () => {
  const l = lead('a', { status: 'found', result: 'x', checks: 1 })
  assert.deepEqual(setLeadEventId(l, 'ev_1'), { ok: true, lead: { ...l, eventId: 'ev_1' } })
  for (const v of [undefined, null, '', ' ', 3]) assert.equal(setLeadEventId(l, v).ok, false)
})

test('pruneLeads: keeps the newest 200 done leads by statusAt; active leads and order are untouched', () => {
  // 205 done leads whose statusAt runs against creation order, with active leads between them
  const done = Array.from({ length: LEAD_DONE_KEEP + 5 }, (_, i) => lead(`d${i}`, { status: ['found', 'nothing', 'dropped'][i % 3], statusAt: T0 + (LEAD_DONE_KEEP + 5 - i) }))
  const list = [lead('o1'), ...done.slice(0, 100), lead('c1', { status: 'checking', statusAt: 1 }), ...done.slice(100), lead('o2', { statusAt: 1 })]
  const kept = pruneLeads(list)
  assert.equal(kept.length, list.length - 5)
  // the five oldest by statusAt are the last five done leads
  const gone = new Set(list.filter((l) => !kept.includes(l)).map((l) => l.id))
  assert.deepEqual([...gone].sort(), done.slice(-5).map((l) => l.id).sort())
  assert.deepEqual(kept.map((l) => l.id), list.filter((l) => !gone.has(l.id)).map((l) => l.id), 'order kept')
  for (const id of ['o1', 'o2', 'c1']) assert.ok(kept.some((l) => l.id === id), `${id} is active and stays`)
  // at or below the limit nothing is cut, and the input is not changed
  const small = [...done.slice(0, LEAD_DONE_KEEP), lead('o')]
  assert.deepEqual(pruneLeads(small), small)
  assert.notEqual(pruneLeads(small), small)
  // equal statusAt: the later one in the pool survives
  const ties = Array.from({ length: LEAD_DONE_KEEP + 1 }, (_, i) => lead(`t${i}`, { status: 'found', statusAt: T0 }))
  assert.deepEqual(pruneLeads(ties).map((l) => l.id), ties.slice(1).map((l) => l.id))
})
