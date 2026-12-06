import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { draftWith, openWithDraft } from '../client/src/admin/main-draft.js'
import zh from '../client/src/i18n/admin-zh.js'
import en from '../client/src/i18n/admin-en.js'

const src = p => readFile(new URL(`../${p}`, import.meta.url), 'utf8')
const S = '根据规则，新建一个消息渠道（并首轮检索）：'

test('the sentence goes first; text already in the composer is kept after it, never replaced', () => {
  assert.equal(draftWith(S, ''), S)
  assert.equal(draftWith(S, '   '), S)
  assert.equal(draftWith(S, undefined), S)
  assert.equal(draftWith(S, '学校邮箱'), `${S}学校邮箱`)
  assert.equal(draftWith(S, `${S}学校邮箱`), `${S}学校邮箱`, 'a second click does not repeat it')
})

test('openWithDraft: opens the conversation, waits for its composer, fills it (not sent), focuses', async () => {
  const calls = []
  let ready = 0
  const input = { state: { getSnapshot: () => ({ draft: '' }) }, setDraft: t => calls.push(['set', t]), focus: () => calls.push(['focus']), submit: () => calls.push(['submit']) }
  const ok = await openWithDraft({ sessionId: 'main', text: S, openSession: async id => { calls.push(['open', id]); return true }, inputFor: () => (++ready > 2 ? input : undefined), wait: async () => {} })
  assert.equal(ok, true)
  assert.deepEqual(calls, [['open', 'main'], ['set', S], ['focus']], 'never submitted')
  assert.equal(await openWithDraft({ sessionId: 'main', text: S, openSession: async () => false, inputFor: () => input }), false)
  assert.equal(await openWithDraft({ sessionId: null, text: S, openSession: async () => true, inputFor: () => input }), false)
  assert.equal(await openWithDraft({ sessionId: 'main', text: S, openSession: async () => true, inputFor: () => undefined, wait: async () => {}, tries: 3 }), false)
})

test('"New channel" asks the main conversation; disabled with the usual reason while it is unavailable', async () => {
  const ch = await src('client/src/admin/sections/Channels.jsx')
  assert.match(ch, /onClick=\{askMain\}/)
  assert.match(ch, /disabled=\{frozen \|\| asking\.phase === 'saving'\}/)
  assert.match(ch, /\{frozen \? <span className="tda-small tda-muted">\{t\('main\.openDisabled'\)\}<\/span> : null\}/)
  assert.match(ch, /actions\.openWithDraft\(res\.sessionId, t\('ch\.newPrompt'\)\)/)
  const reg = await src('client/src/admin/register.js')
  assert.match(reg, /openWithDraft: \(sessionId, text\) => openWithDraft\(\{ sessionId, text, openSession, inputFor: conversationInput \}\)/)
  assert.equal(zh['ch.newPrompt'], S, 'full-width colon, cursor right after it')
  assert.equal(en['ch.newPrompt'], 'Following the rules, create a new message channel (and run its first check): ')
})

test('the old name form is gone: no inline name field, no "Create", no client call to POST /channels', async () => {
  const ch = await src('client/src/admin/sections/Channels.jsx')
  assert.doesNotMatch(ch, /createChannel|ch\.newName|ch\.create'|setAdding|onCreated/)
  const api = await src('client/src/admin/api.js')
  assert.doesNotMatch(api, /createChannel/)
  for (const d of [zh, en]) for (const k of ['ch.newName', 'ch.create']) assert.ok(!(k in d), k)
})
