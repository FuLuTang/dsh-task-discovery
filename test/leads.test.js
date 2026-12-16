import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  LEAD_OPEN_MAX, LEAD_CLOSED_KEEP, LEAD_LIMITS, LEAD_OUTCOMES, clipConclusion, closeLead, createLead, isDateKey, leadNotYet, openLeadRefs, pruneLeads, setLeadEventId, validateLeadInput,
} from '../host/core/leads.js'

const T0 = Date.UTC(2026, 11, 16, 9)
const input = (over = {}) => ({ question: 'Is the new rule in the handbook already applied to the open request?', why: 'the rule changed last week', where: 'shared drive /handbook, mail thread "request"', from: { kind: 'main' }, ...over })

/** @returns {import('../host/core/types.js').TdLead} */
function lead(id, over = {}) {
  return { id, question: `q ${id}`, why: '', where: '', notBefore: null, from: { kind: 'main' }, createdAt: T0, status: 'open', statusAt: T0, outcome: null, conclusion: null, eventId: null, ...over }
}

test('validateLeadInput: required question, limits after trim, optional why / where / notBefore, origin shapes', () => {
  const ok = validateLeadInput({ question: '  Why?  ', from: { kind: 'channel', channelId: 'ch_a' } })
  assert.deepEqual(ok, { ok: true, value: { question: 'Why?', why: '', where: '', notBefore: null, from: { kind: 'channel', channelId: 'ch_a' } } })
  assert.deepEqual(validateLeadInput(input({ why: '  w ', where: ' m ', notBefore: '2026-12-20' })).value, { question: input().question, why: 'w', where: 'm', notBefore: '2026-12-20', from: { kind: 'main' } })
  for (const bad of [null, [], 'x', {}, input({ question: '' }), input({ question: '   ' }), input({ question: 5 })]) {
    const r = validateLeadInput(bad)
    assert.equal(r.ok, false)
    assert.equal(r.code, 'invalid-input')
  }
  assert.ok(validateLeadInput(input({ question: ` ${'q'.repeat(LEAD_LIMITS.question)} ` })).ok)
  assert.equal(validateLeadInput(input({ question: 'q'.repeat(LEAD_LIMITS.question + 1) })).ok, false)
  assert.ok(validateLeadInput(input({ why: 'w'.repeat(LEAD_LIMITS.why) })).ok)
  assert.equal(validateLeadInput(input({ why: 'w'.repeat(LEAD_LIMITS.why + 1) })).ok, false)
  assert.ok(validateLeadInput(input({ where: 'm'.repeat(LEAD_LIMITS.where) })).ok)
  assert.equal(validateLeadInput(input({ where: 'm'.repeat(LEAD_LIMITS.where + 1) })).ok, false)
  assert.equal(validateLeadInput(input({ why: 3 })).ok, false)
  // notBefore: a real date, or empty / null
  assert.equal(validateLeadInput(input({ notBefore: '' })).value.notBefore, null)
  for (const d of ['2026-13-01', '2026-02-30', '20261220', 'tomorrow', 5]) assert.equal(validateLeadInput(input({ notBefore: d })).ok, false, String(d))
  for (const from of [undefined, null, 'main', {}, { kind: 'other' }, { kind: 'channel' }, { kind: 'channel', channelId: '' }]) {
    assert.equal(validateLeadInput(input({ from })).ok, false, JSON.stringify(from))
  }
  assert.deepEqual(validateLeadInput(input({ from: { kind: 'main', channelId: 'x' } })).value.from, { kind: 'main' })
})

test('isDateKey and leadNotYet', () => {
  assert.ok(isDateKey('2026-02-28'))
  assert.equal(isDateKey('2026-02-29'), false)
  assert.equal(leadNotYet(lead('a', { notBefore: '2026-12-20' }), '2026-12-16'), true)
  assert.equal(leadNotYet(lead('a', { notBefore: '2026-12-16' }), '2026-12-16'), false, 'due on the day itself')
  assert.equal(leadNotYet(lead('a'), '2026-12-16'), false)
  assert.equal(leadNotYet(lead('a', { notBefore: '2026-12-20', status: 'closed' }), '2026-12-16'), false)
})

test('createLead: a new lead is open without outcome; id and time come from the caller', () => {
  const r = createLead({ input: input({ notBefore: '2026-12-20' }), leads: [], now: T0, id: 'ld_000000000001' })
  assert.deepEqual(r, { ok: true, lead: { id: 'ld_000000000001', question: input().question, why: 'the rule changed last week', where: input().where, notBefore: '2026-12-20', from: { kind: 'main' }, createdAt: T0, status: 'open', statusAt: T0, outcome: null, conclusion: null, eventId: null } })
  assert.equal(createLead({ input: null, leads: [], now: T0, id: 'x' }).code, 'invalid-input')
})

test('createLead: open leads count towards the cap; a full pool returns them; closed leads do not count', () => {
  const open = Array.from({ length: LEAD_OPEN_MAX }, (_, i) => lead(`a${i}`))
  const full = createLead({ input: input(), leads: open, now: T0, id: 'new' })
  assert.deepEqual([full.ok, full.code], [false, 'list-full'])
  assert.deepEqual(full.list, open.map((l) => ({ id: l.id, question: l.question })))
  assert.ok(createLead({ input: input(), leads: open.slice(1), now: T0, id: 'new' }).ok)
  const closed = LEAD_OUTCOMES.map((outcome, i) => lead(`d${i}`, { status: 'closed', outcome, conclusion: 'c' }))
  assert.ok(createLead({ input: input(), leads: [...open.slice(1), ...closed], now: T0, id: 'new' }).ok)
  assert.equal(createLead({ input: {}, leads: open, now: T0, id: 'new' }).code, 'invalid-input')
  assert.deepEqual(openLeadRefs([lead('a'), lead('c', { status: 'closed' })]), [{ id: 'a', question: 'q a' }])
})

test('closeLead: every outcome with a conclusion; refused without one, with an unknown outcome, or twice', () => {
  for (const outcome of LEAD_OUTCOMES) {
    const r = closeLead({ lead: lead('a'), outcome, conclusion: '  the request already follows the new rule  ', now: T0 + 5 })
    assert.deepEqual(r, { ok: true, lead: { ...lead('a'), status: 'closed', statusAt: T0 + 5, outcome, conclusion: 'the request already follows the new rule' } })
  }
  for (const conclusion of [undefined, '', '  ', 5]) assert.equal(closeLead({ lead: lead('a'), outcome: 'nothing', conclusion, now: T0 }).code, 'invalid-input')
  for (const outcome of [undefined, 'found', 'checking', 'open']) assert.equal(closeLead({ lead: lead('a'), outcome, conclusion: 'c', now: T0 }).code, 'invalid-input')
  const closed = closeLead({ lead: lead('a'), outcome: 'dropped', conclusion: 'c', now: T0 }).lead
  assert.deepEqual(closeLead({ lead: closed, outcome: 'told', conclusion: 'c', now: T0 }), { ok: false, code: 'not-open' })
  // long conclusions are cut and marked
  const exact = 'r'.repeat(LEAD_LIMITS.conclusion)
  assert.equal(closeLead({ lead: lead('a'), outcome: 'noted', conclusion: exact, now: T0 }).lead.conclusion, exact)
  const cut = closeLead({ lead: lead('a'), outcome: 'noted', conclusion: `${exact}${'r'.repeat(123)}`, now: T0 }).lead.conclusion
  assert.match(cut, /\[… truncated: 123 more characters\]$/)
  assert.equal(clipConclusion('short'), 'short')
  // the input lead is not changed
  const src = lead('b')
  closeLead({ lead: src, outcome: 'dropped', conclusion: 'c', now: T0 })
  assert.deepEqual(src, lead('b'))
})

test('setLeadEventId: needs a non-empty string, keeps everything else', () => {
  const l = lead('a', { status: 'closed', outcome: 'told', conclusion: 'x' })
  assert.deepEqual(setLeadEventId(l, 'ev_1'), { ok: true, lead: { ...l, eventId: 'ev_1' } })
  for (const v of [undefined, null, '', ' ', 3]) assert.equal(setLeadEventId(l, v).ok, false)
})

test('pruneLeads: keeps the newest 200 closed leads by statusAt; open leads and order are untouched', () => {
  const closed = Array.from({ length: LEAD_CLOSED_KEEP + 5 }, (_, i) => lead(`d${i}`, { status: 'closed', outcome: 'nothing', conclusion: 'c', statusAt: T0 + (LEAD_CLOSED_KEEP + 5 - i) }))
  const list = [lead('o1'), ...closed.slice(0, 100), lead('o2', { statusAt: 1 }), ...closed.slice(100)]
  const kept = pruneLeads(list)
  assert.equal(kept.length, list.length - 5)
  const gone = new Set(list.filter((l) => !kept.includes(l)).map((l) => l.id))
  assert.deepEqual([...gone].sort(), closed.slice(-5).map((l) => l.id).sort())
  assert.deepEqual(kept.map((l) => l.id), list.filter((l) => !gone.has(l.id)).map((l) => l.id), 'order kept')
  for (const id of ['o1', 'o2']) assert.ok(kept.some((l) => l.id === id))
  const small = [...closed.slice(0, LEAD_CLOSED_KEEP), lead('o')]
  assert.deepEqual(pruneLeads(small), small)
  assert.notEqual(pruneLeads(small), small)
})
