// Channel turn collection for the relay to the main conversation (REVISION-4).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRelayCollector, describeTurnEnd, stoppedByGuard, turnTextsFromLog } from '../host/relay.js'
import { parseTitleLinks, visibleTitle, validateEventInput, dshSessionOf } from '../host/core/events.js'
import { parseInlineLinks, plainTitle } from '../client/src/dock/inline-links.js'

const extract = (content) => content.filter((b) => b.type === 'text').map((b) => b.text).join('')

function harness({ info = () => ({ skip: false, origin: 'plugin' }), log = null } = {}) {
  const out = []
  let n = 0
  const c = createRelayCollector({
    channelOf: (sid) => (sid === 's_ch' ? { id: 'ch_1', name: 'GitHub' } : undefined),
    turnInfo: info,
    readTurnTexts: () => log,
    extractText: extract,
    now: () => 1000,
    newId: () => `r${++n}`,
    onRelay: (r, ctx) => out.push({ ...r, ...ctx }),
  })
  const ev = (sid, type, data) => c.onEvent({ id: sid }, { type, data })
  return { out, ev, c }
}

const msg = (turn, ...blocks) => ({ turn, message: { content: blocks } })
const text = (t) => ({ type: 'text', text: t })

test('one relay per turn: all visible texts in order, no thinking or tools', () => {
  const h = harness()
  h.ev('s_ch', 'turn/start', { turn: 3 })
  h.ev('s_ch', 'assistant/message', msg(3, { type: 'thinking', thinking: 'hmm' }, text('First.'), { type: 'tool_use', name: 'read' }))
  h.ev('s_ch', 'assistant/message', msg(3, text('  ')))
  h.ev('s_ch', 'assistant/message', msg(3, text('Second.')))
  h.ev('s_ch', 'turn/end', { turn: 3, reason: { kind: 'completed' } })
  assert.equal(h.out.length, 1)
  assert.deepEqual(h.out[0], { id: 'r1', channelId: 'ch_1', name: 'GitHub', at: 1000, text: 'First.\n\nSecond.', error: null, origin: 'plugin', urgent: false, guardStopped: false, nothingNew: false })
})

test('加急只认本轮工具标记，空报告、无变化和报错均不加急', () => {
  const { c, ev, out } = harness()
  assert.equal(c.markUrgent('s_ch', '依据'), false)
  for (const turn of [1, 2, 3, 4, 5]) {
    ev('s_ch', 'turn/start', { turn })
    if (turn !== 2) assert.equal(c.markUrgent('s_ch', '依据'), true)
    if (turn === 3) c.markNothingNew('s_ch')
    if (turn !== 4) ev('s_ch', 'assistant/message', msg(turn, text('urgent')))
    ev('s_ch', 'turn/end', { turn, reason: { kind: turn === 5 ? 'error' : 'completed' } })
  }
  assert.deepEqual(out.map(r => r.urgent), [true, false, false, false, false])
  assert.equal(out[0].text, '依据\n\nurgent')
  assert.equal(out[3].text, '')
})

test('背景仅限本轮有效报告；急件优先，不受工具调用顺序影响', () => {
  const { c, ev, out } = harness()
  assert.equal(c.markBackground('s_ch'), false)
  for (const turn of [1, 2, 3, 4, 5, 6, 7]) {
    ev('s_ch', 'turn/start', { turn })
    if (turn === 7) c.markUrgent('s_ch', '急件依据')
    if (turn !== 2) assert.equal(c.markBackground('s_ch'), turn !== 7)
    if (turn === 3) c.markNothingNew('s_ch')
    if (turn === 6) c.markUrgent('s_ch', '急件依据')
    if (turn !== 4) ev('s_ch', 'assistant/message', msg(turn, text('报告正文')))
    ev('s_ch', 'turn/end', { turn, reason: { kind: turn === 5 ? 'error' : 'completed' } })
  }
  assert.deepEqual(out.filter(r => r.background).map(r => r.id), ['r1'])
  assert.deepEqual(out.filter(r => r.urgent).map(r => r.id), ['r6', 'r7'])
})

test('迟到的追问答案带上原问题', () => {
  const { ev, out } = harness({ info: () => ({ skip: false, origin: 'plugin', question: '谁在等？' }) })
  ev('s_ch', 'turn/start', { turn: 1 })
  ev('s_ch', 'assistant/message', msg(1, text('负责人。')))
  ev('s_ch', 'turn/end', { turn: 1, reason: { kind: 'completed' } })
  assert.equal(out[0].text, 'Question: 谁在等？\n\n负责人。')
})

test('errors are relayed with code and message; an empty turn is relayed too; blocked and ask turns are not', () => {
  const h = harness({ info: (sid, turn) => ({ skip: turn === 9, origin: turn === 2 ? 'user' : 'plugin' }) })
  h.ev('s_ch', 'turn/start', { turn: 1 })
  h.ev('s_ch', 'turn/end', { turn: 1, reason: { kind: 'error', error: { code: 'insufficient_balance', message: 'top up' } } })
  h.ev('s_ch', 'turn/start', { turn: 2 })
  h.ev('s_ch', 'turn/end', { turn: 2, reason: { kind: 'completed' } })
  h.ev('s_ch', 'turn/start', { turn: 8 })
  h.ev('s_ch', 'turn/end', { turn: 8, reason: { kind: 'blocked' } })
  h.ev('s_ch', 'turn/start', { turn: 9 })
  h.ev('s_ch', 'assistant/message', msg(9, text('answer')))
  h.ev('s_ch', 'turn/end', { turn: 9, reason: { kind: 'completed' } })
  h.ev('other', 'turn/end', { turn: 1, reason: { kind: 'completed' } })
  assert.deepEqual(h.out.map((r) => [r.text, r.error, r.origin]), [['', 'error: insufficient_balance: top up', 'plugin'], ['', null, 'user']])
})

test('a turn that started before this instance is read from the log; the guard stop is flagged', () => {
  const h = harness({ log: ['from log'] })
  h.ev('s_ch', 'assistant/message', msg(5, text('late')))
  h.ev('s_ch', 'turn/end', { turn: 5, reason: { kind: 'aborted', reason: { kind: 'hook', reason: 'task-discovery: runaway guard' } } })
  assert.equal(h.out[0].text, 'from log')
  assert.equal(h.out[0].guardStopped, true)
  assert.match(h.out[0].error, /aborted \(task-discovery: runaway guard\)/)
})

test('td_nothing_new marks only its own turn; an error or a guard stop is never nothing-new', () => {
  const h = harness()
  assert.equal(h.c.markNothingNew('s_ch'), false, 'no open turn')
  h.ev('s_ch', 'turn/start', { turn: 1 })
  h.ev('s_ch', 'assistant/message', msg(1, { type: 'tool_use', name: 'td_nothing_new' }))
  assert.equal(h.c.markNothingNew('s_ch'), true)
  h.ev('s_ch', 'assistant/message', msg(1, text('Nothing new.')))
  h.ev('s_ch', 'turn/end', { turn: 1, reason: { kind: 'completed' } })
  // the next turn does not inherit the mark
  h.ev('s_ch', 'turn/start', { turn: 2 })
  h.ev('s_ch', 'assistant/message', msg(2, text('PR #3 merged.')))
  h.ev('s_ch', 'turn/end', { turn: 2, reason: { kind: 'completed' } })
  // marked, then the turn fails
  h.ev('s_ch', 'turn/start', { turn: 3 })
  h.c.markNothingNew('s_ch')
  h.ev('s_ch', 'turn/end', { turn: 3, reason: { kind: 'error', error: { code: 'rate_limit' } } })
  // marked, then stopped by the guard: quiet for that reason only
  h.ev('s_ch', 'turn/start', { turn: 4 })
  h.c.markNothingNew('s_ch')
  h.ev('s_ch', 'turn/end', { turn: 4, reason: { kind: 'aborted', reason: { kind: 'hook', reason: 'task-discovery: runaway guard' } } })
  assert.deepEqual(h.out.map((r) => [r.text, r.nothingNew, r.guardStopped]), [['Nothing new.', true, false], ['PR #3 merged.', false, false], ['', false, false], ['', false, true]])
})

test('turn end descriptions and log reading', () => {
  assert.equal(describeTurnEnd({ kind: 'completed' }), null)
  assert.equal(describeTurnEnd({ kind: 'interrupted' }), 'interrupted')
  assert.equal(describeTurnEnd({ kind: 'max-tokens' }), 'stopped at the output token limit')
  assert.equal(stoppedByGuard({ kind: 'aborted', reason: { kind: 'user' } }), false)
  const events = [
    { type: 'turn/start', data: { turn: 1 } },
    { type: 'assistant/message', data: { turn: 1, message: { content: [text('a')] } } },
    { type: 'assistant/message', data: { turn: 2, message: { content: [text('b')] } } },
  ]
  assert.deepEqual(turnTextsFromLog(events, 1, extract), ['a'])
  assert.equal(turnTextsFromLog(events, 7, extract), null)
})

test('event titles: inline http(s) links, several allowed, length counted on visible text', () => {
  assert.deepEqual(parseTitleLinks('Fix [PR 1](https://g/1) and [PR 2](http://g/2)'), [
    { type: 'text', text: 'Fix ' }, { type: 'link', text: 'PR 1', url: 'https://g/1' }, { type: 'text', text: ' and ' }, { type: 'link', text: 'PR 2', url: 'http://g/2' },
  ])
  assert.deepEqual(parseTitleLinks('a [x](javascript:alert(1)) b'), [{ type: 'text', text: 'a x b' }])
  const long = `${'x'.repeat(190)} [here](https://example.com/${'y'.repeat(500)})`
  assert.equal(validateEventInput({ title: long, prompt: 'p', channelId: 'c' }).ok, true, 'link targets do not count')
  assert.equal(validateEventInput({ title: 'z'.repeat(201), prompt: 'p', channelId: 'c' }).ok, false)
  assert.equal(validateEventInput({ title: '[](https://x)', prompt: 'p', channelId: 'c' }).ok, true)
})

test('Host and dock agree on visible titles without changing either link format', () => {
  const title = '[ 文档 ](https://A.example/x(y))[讨论](dsh://session/s-1)'
  assert.deepEqual(parseTitleLinks(title), [
    { type: 'link', text: '文档', url: 'https://A.example/x(y)' },
    { type: 'link', text: '讨论', url: 'dsh://session/s-1' },
  ])
  assert.deepEqual(parseInlineLinks(title), [
    { type: 'link', text: '文档', url: 'https://a.example/x(y)' },
    { type: 'session', text: '讨论', sessionId: 's-1' },
  ])
  assert.equal(visibleTitle(title), '文档讨论')
  assert.equal(plainTitle(title), '文档讨论')
  for (const [source, text] of [
    ['旧标题 [未完', '旧标题 [未完'], ['[](https://x)', '[](https://x)'], ['[ ](dsh://session/s)', '[ ](dsh://session/s)'],
    ['[旧路径](</a b(x)>) [坏网址](https://) [会话](dsh://session/a.b)', '旧路径 坏网址 会话'],
  ]) {
    const expected = [{ type: 'text', text }]
    assert.deepEqual(parseTitleLinks(source), expected)
    assert.deepEqual(parseInlineLinks(source), expected)
  }
  const validate = title => validateEventInput({ title, prompt: 'p', channelId: 'c' })
  const atLimit = 'x'.repeat(196) + title
  assert.equal(validate(atLimit).value.title, atLimit)
  assert.equal(validate(atLimit + '!').ok, false)
  assert.equal(validate(`[x](https://a.example/${'y'.repeat(2000)})`).ok, false)
})

test('event titles: dsh://session/<id> links open a DSH conversation; other schemes stay text; length on visible text', () => {
  assert.deepEqual(parseTitleLinks('Back to [this chat](dsh://session/session-9773_ab) now'), [
    { type: 'text', text: 'Back to ' }, { type: 'link', text: 'this chat', url: 'dsh://session/session-9773_ab' }, { type: 'text', text: ' now' },
  ])
  for (const bad of ['dsh://session/a.b', 'dsh://session/', 'dsh://workspace/x', 'file:///etc/passwd', `dsh://session/${'a'.repeat(129)}`]) {
    assert.equal(parseTitleLinks(`[x](${bad})`).length, 1, bad)
    assert.equal(parseTitleLinks(`[x](${bad})`)[0].type, 'text', bad)
  }
  assert.equal(dshSessionOf('dsh://session/s-1'), 's-1')
  assert.equal(dshSessionOf('https://x'), null)
  assert.equal(visibleTitle('[A](dsh://session/s1) and [B](https://b)'), 'A and B')
  const long = `${'x'.repeat(195)} [here](dsh://session/${'s'.repeat(128)})`
  assert.equal(validateEventInput({ title: long, prompt: 'p', channelId: 'c' }).ok, true)
})
