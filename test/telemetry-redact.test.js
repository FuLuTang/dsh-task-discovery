import assert from 'node:assert/strict'
import { hostname, userInfo } from 'node:os'
import test from 'node:test'
import { createRedactor } from '../host/telemetry-redact.js'

const row = { channel: '邮件', title: '请联系张三', detail: '向甲公司提交星云' }
const masked = { channel: '邮件', title: '请联系[PERSON]', detail: '向[ORG]提交[PROJECT]' }

async function fixture(events = []) {
  const channels = [{ name: '邮件 · North' }, { name: '资料 - North Campus (Fox+Kit)' }]
  const store = { listChannels: () => channels, listEvents: () => [...events], getChannel: (id) => channels[id] }
  const calls = []
  const opts = { channelModel: { provider: 'p', model: 'm' }, mainModel: { provider: 'unused', model: 'unused' } }
  const reply = { body: JSON.stringify([masked]), kind: 'stop' }
  const llm = {
    async *stream(request) {
      calls.push(request)
      if (reply.error) throw new Error('failed')
      yield { type: 'reasoning-delta', text: 'do not expose' }
      yield { type: 'text-delta', text: reply.body.slice(0, 5) }
      yield { type: 'text-delta', text: reply.body.slice(5) }
      if (reply.kind) yield { type: 'finish', reason: { kind: reply.kind } }
    },
  }
  const ctx = { get: (name) => name === 'llm' ? llm : null }
  return { ...await createRedactor({ ctx, store, config: { get: () => opts } }), channels, calls, opts, reply }
}

test('local masks structured secrets and channel aliases, longest first, before clipping', async () => {
  const { local, channels } = await fixture()
  const result = local({
    channel: '资料 - North Campus (Fox+Kit)',
    title: 'north campus FOX+KIT https://example.com/a dsh://session/123 foo+bar@example.com @账号 +33 6 12 34 56 78',
    detail: String.raw`/opt/private/test; C:\Users\someone\notes; ~/docs; sk-testsecret ghp_short 123456`,
    prompt: 'never',
  })
  assert.deepEqual(result, {
    channel: '资料 - <ORG> (<ORG>)',
    title: '<ORG> <ORG> <URL> <SESSION> <EMAIL> <ACCOUNT> <PHONE>',
    detail: '<PATH>; <PATH>; <PATH>; <TOKEN> <TOKEN> <NUMBER>',
  })
  for (const title of [hostname(), userInfo().username]) assert.notEqual(local({ title }).title, title)
  channels.push({ name: '新渠道·校区' })
  assert.equal(local({ title: '校区' }).title, '<ORG>')
  assert.deepEqual(local({ channel: '消息·Alpha-Beta', title: 'alpha-beta', detail: '"/Users/Some Name/file" Bearer xyz/abc+' }), {
    channel: '消息·<ORG>', title: '<ORG>', detail: '<PATH> <TOKEN>',
  })
  const detail = local({ detail: '🙂'.repeat(158) + 'private@example.com' }).detail
  assert.equal([...detail].length, 160)
  assert.ok(!detail.includes('pr'))
})

test('local removes entire credential assignments, including quoted and truncated values', async () => {
  const { local } = await fixture()
  for (const title of [
    'password="shortFake123"', 'api_key: "fakeAb12"', "PASSWD = 'two words'", 'secret=`x y`',
    '"token": "abc def"', 'apikey=short', 'API-Key: xyz', 'Authorization: Bearer abc/def+',
    'authorization: Basic YWJj', 'token="truncated value', String.raw`secret="a\"b c"`,
  ]) assert.equal(local({ title }).title, '<TOKEN>')
  assert.equal(local({ title: 'password="abc", token=def；完成' }).title, '<TOKEN>, <TOKEN>；完成')
})

test('Windows paths include spaces and end at a closing quote or separator', async () => {
  const { local } = await fixture()
  for (const path of [String.raw`C:\Users\Demo Name\sample.txt`, String.raw`\\server\My Share\Notes.txt`, 'D:/My Docs/file name.txt']) {
    assert.equal(local({ title: `打开 ${path}，完成` }).title, '打开 <PATH>，完成')
    assert.equal(local({ title: `"${path}, backup" 完成` }).title, '<PATH> 完成')
    assert.equal(local({ title: `'${path}' 完成` }).title, '<PATH> 完成')
  }
})

test('未加引号的路径与旧占位符残片遮到句读或行尾，回显残片拒绝整批', async () => {
  const { local, clean, calls, reply } = await fixture()
  for (const path of ['/Users/Example/Family Secret Plan.pdf', '/tmp/Sample Documents/June.txt', '~/Some Files/list.txt',
    String.raw`<PATH> Name\Private\file.txt`, '<PATH> Secret Plan.pdf', '<PATH> Documents<PATH>', String.raw`\\server\My Share\file.txt`]) {
    assert.equal(local({ title: path }).title, '<PATH>')
    for (const sep of ['，', '。', '；', ';', ',', '\n', ')', '）']) assert.equal(local({ title: `${path}${sep}完成` }).title, `<PATH>${sep}完成`)
  }
  const old = { ...row, detail: String.raw`<PATH> Name\Private\file.txt` }
  reply.body = JSON.stringify([old])
  const codes = []
  assert.deepEqual(await clean([old], undefined, code => codes.push(code)), [])
  assert.deepEqual(codes, ['invalid_output'])
  assert.equal(JSON.parse(calls[0].messages[0].content[0].text)[0].detail, '<PATH>')
  // A permitted substitution removes the delimiter, creating a path suffix
  // that only the second pass can spot.
  reply.body = JSON.stringify([{ ...row, detail: '<PATH>[PERSON]extra' }])
  assert.deepEqual(await clean([{ ...row, detail: '<PATH>，extra' }], undefined, code => codes.push(code)), [])
  assert.deepEqual(codes, ['invalid_output', 'invalid_output'])
})

test('clean applies current rules before sending legacy rows and rejects new sensitive matches after streaming', async () => {
  const { clean, calls, reply, channels } = await fixture()
  const old = { channel: '邮件 · North', title: 'password="shortFake123" api_key: "fakeAb12"', detail: String.raw`D:\Secret Folder\notes.txt，完成` }
  const safe = { channel: '邮件 · <ORG>', title: '<TOKEN> <TOKEN>', detail: '<PATH>，完成' }
  reply.body = JSON.stringify([safe])
  assert.deepEqual(await clean([old]), [safe])
  assert.deepEqual(JSON.parse(calls[0].messages[0].content[0].text), [safe])
  const reports = []
  reply.body = JSON.stringify([safe, masked])
  const pending = clean([old, row], undefined, (code) => reports.push(code))
  channels.push({ name: '部门 · 请联系' })
  assert.deepEqual(await pending, [])
  assert.deepEqual(reports, ['invalid_output'])
  assert.equal(calls.length, 2)
})

test('preview sorts newest three and never substitutes prompt for missing detail', async () => {
  const { preview, calls } = await fixture([1, 4, 2, 3].map((createdAt) => ({
    createdAt, channelId: 0, title: `${createdAt}`, prompt: 'private', report: 'private', detail: null,
  })))
  assert.deepEqual(preview(), { samples: ['4', '3', '2'].map((title) => ({
    before: { channel: '邮件 · North', title, detail: '' }, after: { channel: '邮件 · <ORG>', title, detail: '' },
  })) })
  assert.equal(calls.length, 0)
})

test('one isolated channel-model stream per batch; input and output allow only three strings', async () => {
  const { clean, calls, reply } = await fixture()
  const signal = new AbortController().signal
  const other = { channel: '', title: '待确认', detail: '' }
  reply.body = JSON.stringify([masked, other])
  assert.deepEqual(await clean([{ ...row, prompt: 'private', report: 'private', toJSON: () => 'private' }, other], signal), [masked, other])
  assert.equal(calls.length, 1)
  const [request] = calls
  assert.equal(request.provider, 'p')
  assert.equal(request.model, 'm')
  assert.equal(request.signal, signal)
  assert.deepEqual(request.messages, [{ role: 'user', content: [{ type: 'text', text: JSON.stringify([row, other]) }] }])
  assert.doesNotMatch(JSON.stringify(request), /private/)
})

test('invalid additions, reordered fields or rows, and broken streams discard the whole batch', async () => {
  const { clean, reply, calls } = await fixture()
  const other = { ...row, title: '另一条' }
  for (const invalid of [null, {}, { ...masked, prompt: 'private' }, { ...masked, detail: 1 },
    ...['请联系[PERSON]张三', '请联系[SECRET]', '[PERSON]泄露', '另一条', row.detail, '请张三', '请[ORG]联[PERSON]联系'].map((title) => ({ ...masked, title }))]) {
    reply.body = JSON.stringify([invalid, other])
    assert.deepEqual(await clean([row, other]), [])
  }
  for (const body of ['not json', '{}', '[]', JSON.stringify([other, row]), JSON.stringify([masked])]) {
    reply.body = body
    assert.deepEqual(await clean([row, other]), [])
  }
  for (const kind of [null, 'aborted', 'length', 'error']) {
    reply.kind = kind
    assert.deepEqual(await clean([row]), [])
  }
  reply.error = true
  const count = calls.length
  assert.deepEqual(await clean([row]), [])
  assert.equal(calls.length, count + 1)
})

test('no invocation when cancelled, empty or lacking a configured channel model', async () => {
  const { clean, opts, calls } = await fixture()
  assert.deepEqual(await clean([row], AbortSignal.abort()), [])
  assert.deepEqual(await clean([]), [])
  opts.channelModel = null
  assert.deepEqual(await clean([row]), [])
  assert.equal(calls.length, 0)
})

test('clean reports exactly one status code and never passes text or errors to the callback', async () => {
  const { clean, opts, reply, calls } = await fixture()
  async function check(code, rows = [row], signal) {
    const reports = []
    const result = await clean(rows, signal, (...args) => reports.push(args))
    assert.deepEqual(reports, [[code]])
    assert.deepEqual(result, code === 'success' ? [masked] : [])
  }
  await check('no_text', [])
  await check('error', [row], AbortSignal.abort())
  await check('success')
  assert.deepEqual(await clean([row], undefined, () => { throw new Error('observer') }), [masked])
  reply.body = 'private malformed output'
  await check('invalid_json')
  reply.body = '{}'
  await check('invalid_output')
  reply.body = JSON.stringify([{ ...masked, title: 'private addition' }])
  await check('invalid_output')
  reply.kind = 'aborted'
  await check('error')
  reply.error = true
  await check('error')
  opts.channelModel = null
  await check('no_model')
  assert.equal(calls.length, 7)
})
