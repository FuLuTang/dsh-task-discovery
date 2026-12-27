import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { CONVERSATION_NAME_KEY, DEFAULT_CONVERSATION_NAME, channelDisplayName, itemChannelName } from '../client/src/i18n/channel-name.js'
import { channelCard } from '../client/src/admin/channel-card.js'
import zh from '../client/src/i18n/zh.js'
import en from '../client/src/i18n/en.js'

const tZh = k => zh[k] ?? k
const tEn = k => en[k] ?? k

test('machine channel is localized, respects renames and offers no delete action', () => {
  const machine = { id: 'machine', name: 'Local environment', builtin: 'machine' }
  assert.equal(channelCard(machine, tZh).title, '本机环境')
  assert.equal(channelCard(machine, tEn).title, machine.name)
  assert.equal(itemChannelName(machine.name, tZh), '本机环境')
  assert.equal(channelDisplayName({ ...machine, name: '机器' }, tZh), '机器')
  assert.equal(channelCard(machine).canDelete, false)
})

test('built-in conversation channel: 「对话」 in Chinese, Conversations in English', () => {
  assert.equal(zh[CONVERSATION_NAME_KEY], '对话')
  assert.equal(en[CONVERSATION_NAME_KEY], 'Conversations')
  const builtin = { id: 'conversation', name: 'Conversations', builtin: 'conversation' }
  assert.equal(channelDisplayName(builtin, tZh), '对话')
  assert.equal(channelDisplayName(builtin, tEn), 'Conversations')
  assert.equal(channelDisplayName({ ...builtin, name: '' }, tZh), '对话', 'no name: the default')
})

test('a name the user changed is shown as is; other channels are never translated', () => {
  assert.equal(channelDisplayName({ id: 'conversation', name: '我的对话', builtin: 'conversation' }, tZh), '我的对话')
  assert.equal(channelDisplayName({ id: 'mail', name: 'Conversations', builtin: null }, tZh), 'Conversations', 'only the built-in one')
  assert.equal(channelDisplayName({ id: 'mail', name: '邮箱' }, tZh), '邮箱')
})

test('the Host still creates the built-in channel with the default name this relies on', async () => {
  const src = await readFile(new URL('../host/core/channels.js', import.meta.url), 'utf8')
  assert.ok(src.includes(`name: '${DEFAULT_CONVERSATION_NAME}'`))
})

test('channel cards and the suggestion card use the translated name', () => {
  const builtin = { id: 'conversation', name: 'Conversations', builtin: 'conversation', session: { state: 'none' } }
  assert.equal(channelCard(builtin, tZh).title, '对话')
  assert.equal(channelCard(builtin, tEn).title, 'Conversations')
  assert.equal(channelCard(builtin).title, 'Conversations', 'no t: raw name')
  assert.equal(itemChannelName('Conversations', tZh), '对话')
  assert.equal(itemChannelName('Conversations', tEn), 'Conversations')
  assert.equal(itemChannelName('GitHub · Conversations', tZh), 'GitHub · Conversations', 'only the exact default name')
  assert.equal(itemChannelName('', tZh), '')
})
