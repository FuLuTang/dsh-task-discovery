import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildStdin, parseJsonOutput, evaluateRun, hashOutput, foldRunResult, applyRoundOutcome, mergePending, mergeAnchorStates,
  MAX_OUTPUT_BYTES, SNAPSHOT_TEXT_BYTES, MAX_PENDING_PER_CHANNEL,
} from '../host/core/script-io.js'
import { newChannel } from '../host/core/channels.js'

const NOW = 1_760_000_000_000
const script = (over = {}) => ({ id: 's1', argv: ['node', 'x.js'], mode: 'json', description: '', timeoutSec: 60, progress: { cursor: 1 }, lastRunAt: null, lastError: null, ...over })
const ok = (stdout) => ({ exitCode: 0, stdout })

test('buildStdin', () => {
  assert.deepEqual(JSON.parse(buildStdin({ progress: undefined, anchors: [{ externalId: 'a', url: null }], now: 5 })), { progress: null, anchors: [{ externalId: 'a', url: null }], now: 5 })
})

test('parseJsonOutput accepts valid shapes', () => {
  const r = parseJsonOutput(JSON.stringify({ items: [{ externalId: 'e', url: 'u', time: 3, text: 'hi' }, { text: 'bare' }], anchors: { e: 'open', f: 'closed' }, progress: { c: 2 }, extra: 1 }))
  assert.ok(r.ok)
  assert.deepEqual(r.items[1], { externalId: null, url: null, time: null, text: 'bare' })
  assert.deepEqual(r.anchors, { e: 'open', f: 'closed' })
  assert.equal(r.hasProgress, true)
  const empty = parseJsonOutput('{}')
  assert.ok(empty.ok && empty.items.length === 0 && !empty.hasProgress)
  const nullProgress = parseJsonOutput('{"progress":null}')
  assert.ok(nullProgress.ok && nullProgress.hasProgress && nullProgress.progress === null)
  assert.ok(parseJsonOutput(Buffer.from('{"items":[]}')).ok)
  const links = parseJsonOutput(JSON.stringify({ items: [{ text: 'a', url: 'javascript:x' }, { text: 'b', url: 'https://ok' }] }))
  assert.deepEqual(links.items.map((i) => i.url), [null, 'https://ok'], 'non-http(s) links dropped')
})

test('parseJsonOutput rejects every bad shape', () => {
  const bad = [
    ['not json', 'invalid-json'],
    ['[]', 'invalid-shape'],
    ['"x"', 'invalid-shape'],
    ['{"items":{}}', 'invalid-shape'],
    ['{"items":[1]}', 'invalid-shape'],
    ['{"items":[{"text":""}]}', 'invalid-shape'],
    ['{"items":[{"text":"x","time":"yesterday"}]}', 'invalid-shape'],
    ['{"items":[{"text":"x","externalId":5}]}', 'invalid-shape'],
    ['{"items":[{"text":"x","url":5}]}', 'invalid-shape'],
    ['{"anchors":[]}', 'invalid-shape'],
    ['{"anchors":{"a":"maybe"}}', 'invalid-shape'],
  ]
  for (const [out, code] of bad) {
    const r = parseJsonOutput(out)
    assert.equal(r.ok, false, out)
    assert.equal(r.code, code, out)
  }
  const big = JSON.stringify({ items: [{ text: 'x'.repeat(MAX_OUTPUT_BYTES) }] })
  assert.equal(parseJsonOutput(big).code, 'output-too-large')
})

test('evaluateRun failures never advance progress', () => {
  const s = script()
  for (const outcome of [
    { exitCode: 1, stdout: '{"progress":{"cursor":9}}', stderr: 'boom' },
    { exitCode: null, signal: 'SIGKILL', stdout: '' },
    { exitCode: 0, timedOut: true, stdout: '{"progress":{"cursor":9}}' },
    { exitCode: 0, outputOverflow: true, stdout: '' },
    { exitCode: 0, spawnError: 'sandbox unavailable', stdout: '' },
    { exitCode: 0, stdout: 'garbage' },
  ]) {
    const r = evaluateRun({ script: s, outcome, now: NOW })
    assert.equal(r.ok, false)
    assert.ok(r.error)
    assert.deepEqual(r.progress, s.progress)
    assert.equal(r.progressChanged, false)
  }
  assert.match(evaluateRun({ script: s, outcome: { exitCode: 2, stdout: '', stderr: 'bad thing' }, now: NOW }).error, /code 2: bad thing/)
})

test('evaluateRun json mode', () => {
  const r = evaluateRun({ script: script(), outcome: ok(JSON.stringify({ items: [{ externalId: 'e1', text: 'new PR' }], anchors: { a: 'closed' }, progress: { cursor: 2 } })), now: NOW })
  assert.ok(r.ok)
  assert.deepEqual(r.pending, [{ scriptId: 's1', at: NOW, externalId: 'e1', url: null, time: null, text: 'new PR' }])
  assert.deepEqual(r.anchors, { a: 'closed' })
  assert.ok(r.progressChanged)
  const keep = evaluateRun({ script: script(), outcome: ok('{"items":[]}'), now: NOW })
  assert.deepEqual(keep.progress, { cursor: 1 })
  assert.equal(keep.progressChanged, false)
})

test('evaluateRun snapshot mode: first run, unchanged, changed, truncation', () => {
  const s = script({ mode: 'snapshot', progress: null })
  const first = evaluateRun({ script: s, outcome: ok('page v1'), now: NOW })
  assert.ok(first.ok && first.pending.length === 0 && first.progressChanged)
  assert.deepEqual(first.progress, { hash: hashOutput('page v1') })
  const s2 = { ...s, progress: first.progress }
  const same = evaluateRun({ script: s2, outcome: ok('page v1'), now: NOW })
  assert.ok(same.ok && same.pending.length === 0 && !same.progressChanged)
  const changed = evaluateRun({ script: s2, outcome: ok('page v2'), now: NOW })
  assert.equal(changed.pending.length, 1)
  assert.equal(changed.pending[0].text, 'page v2')
  const long = '汉'.repeat(SNAPSHOT_TEXT_BYTES) // 3 bytes each
  const big = evaluateRun({ script: s2, outcome: ok(long), now: NOW })
  assert.ok(Buffer.byteLength(big.pending[0].text) <= SNAPSHOT_TEXT_BYTES)
  assert.ok(!big.pending[0].text.includes('\uFFFD'))
})

test('foldRunResult, applyRoundOutcome, mergePending, mergeAnchorStates', () => {
  const ch = newChannel({ id: 'ch1', fields: { name: 'x', scripts: [script()] }, now: NOW })
  const evalOk = evaluateRun({ script: script(), outcome: ok(JSON.stringify({ items: [{ externalId: 'e', text: 't' }], progress: { cursor: 5 } })), now: NOW })
  const folded = foldRunResult(ch, 's1', evalOk, NOW)
  assert.deepEqual(folded.scripts[0].progress, { cursor: 5 })
  assert.equal(folded.scripts[0].lastRunAt, NOW)
  assert.equal(folded.pending.length, 1)
  const evalBad = evaluateRun({ script: folded.scripts[0], outcome: { exitCode: 1, stdout: '' }, now: NOW + 1 })
  const failed = foldRunResult(folded, 's1', evalBad, NOW + 1)
  assert.equal(folded.lastReadAt, NOW)
  assert.equal(failed.lastReadAt, NOW)
  assert.equal(foldRunResult({ ...folded, lastReadAt: undefined }, 's1', evalBad, NOW + 1).lastReadAt, NOW)
  assert.equal(foldRunResult({ ...folded, lastReadAt: NOW + 5 }, 's1', evalOk, NOW + 2).lastReadAt, NOW + 5)
  assert.deepEqual(failed.scripts[0].progress, { cursor: 5 })
  assert.ok(failed.scripts[0].lastError)
  assert.equal(failed.pending.length, 1)
  assert.equal(applyRoundOutcome(failed, { anyFailed: true }).failStreak, 1)
  assert.equal(applyRoundOutcome({ ...failed, failStreak: 4 }, { anyFailed: false }).failStreak, 0)
  assert.equal(applyRoundOutcome(failed, { anyFailed: false }), failed)

  const p = (id, ext, text) => ({ scriptId: id, at: NOW, externalId: ext, url: null, time: null, text })
  const merged = mergePending([p('s', 'e', 'old'), p('s', null, 'x')], [p('s', 'e', 'new'), p('s', null, 'y')])
  assert.deepEqual(merged.map((m) => m.text), ['x', 'new', 'y'])
  const many = Array.from({ length: MAX_PENDING_PER_CHANNEL + 5 }, (_, i) => p('s', null, String(i)))
  const capped = mergePending([], many)
  assert.equal(capped.length, MAX_PENDING_PER_CHANNEL)
  assert.equal(capped[0].text, '5')
  assert.deepEqual(mergeAnchorStates([{ a: 'open', b: 'unknown' }, { a: 'closed', b: 'open', c: 'unknown' }]), { a: 'closed', b: 'open', c: 'unknown' })
})
