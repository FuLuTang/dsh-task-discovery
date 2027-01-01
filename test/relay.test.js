// Channel turn collection for the relay to the main conversation (REVISION-4).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRelayCollector, recentMessages } from '../host/relay.js'
import { parseTitleLinks, visibleTitle, validateEventInput, dshSessionOf } from '../host/core/events.js'
import { parseInlineLinks, plainTitle } from '../client/src/dock/inline-links.js'

const text = text => ({ type: 'text', text })
const input = (value, source = { kind: 'user' }) => ({ type: 'user/message', data: { source, content: [text(value)] } })
const reply = (turn, ...content) => ({ type: 'assistant/message', data: { turn, message: { content } } })
const end = (turn, kind = 'completed') => ({ type: 'turn/end', data: { turn, reason: { kind } } })

test('最近四条按时间顺序，用户、插件分开，不带思考、工具及中间回复', () => {
  const events = [input('旧问题'), reply(1, text('旧回复')), end(1),
    input('检查', { kind: 'task-discovery' }), reply(2, text('中间步骤')), reply(2, text('两封邮件')), end(2),
    input('通知', { kind: 'schedule' }), input('谁发的？'), reply(3, text('查询'), { type: 'tool-call' }),
    reply(3, { type: 'thinking', text: '思考' }, text('甲和乙')), end(3)]
  assert.deepEqual(recentMessages(events, 3), { text: 'Plugin: 检查\n\nChannel: 两封邮件\n\nUser: 谁发的？\n\nChannel: 甲和乙', answer: '甲和乙' })
})

test('没有最终回答时不拿旧回答或工具前的文字补位', () => {
  const events = [reply(1, text('旧回复')), end(1), input('新问题')]
  for (const last of [[], [reply(2, text('查询'), { type: 'tool-call' })], [reply(2, text('中途')), reply(2, text(' '))]]) {
    assert.equal(recentMessages([...events, ...last, end(2)], 2), null)
  }
  assert.equal(recentMessages([...events, reply(2, text('中止')), end(2, 'aborted'), reply(3, text('完成'))], 3).text,
    'Channel: 旧回复\n\nUser: 新问题\n\nChannel: 完成')
})

test('按单条截断，长问题不挤掉答案', () => {
  const events = [input('x'.repeat(16001)), reply(1, text('y'.repeat(16002))), end(1)]
  const { text: body } = recentMessages(events, 1)
  assert.match(body, /User: x{16000}\n\n.*1 more characters; the full text is in the channel conversation/)
  assert.match(body, /Channel: y{16000}\n\n.*2 more characters; the full text is in the channel conversation/)
})

test('静默优先于急件，急件优先于背景，标记只在本轮生效', () => {
  const c = createRelayCollector()
  c.start('a')
  assert.ok(c.markBackground('a'))
  assert.ok(c.markUrgent('a', '急'))
  assert.equal(c.markBackground('a'), false)
  assert.deepEqual(c.finish('a'), { urgentNote: '急' })
  c.start('a')
  c.markUrgent('a', '急')
  c.markNothingNew('a')
  assert.equal(c.markUrgent('a', '急'), false)
  assert.deepEqual(c.finish('a'), { nothingNew: true })
  assert.equal(c.markNothingNew('a'), false)
  assert.deepEqual(c.finish('a'), {})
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
