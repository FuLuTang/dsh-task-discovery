import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { channelStatus } from '../client/src/admin/channel-card.js'
import zh from '../client/src/i18n/admin-zh.js'
import en from '../client/src/i18n/admin-en.js'

const base = { enabled: true, scripts: [], failStreak: 0, pendingCount: 0, session: { state: 'ok' }, lastWakeAt: null }
const script = (lastRunAt, lastError = null) => ({ id: 's', lastRunAt, lastError })

test('one quiet line when all is well: the latest check time', () => {
  const s = channelStatus({ ...base, scripts: [script(100), script(300)], lastWakeAt: 200 })
  assert.deepEqual(s, { tone: 'ok', key: 'ch.state.ok', params: {}, at: 300 })
  assert.equal(channelStatus({ ...base, builtin: 'conversation', lastWakeAt: 50 }).key, 'ch.state.okConversation')
  assert.equal(channelStatus(base).key, 'ch.state.never')
})

test('problems first: failed check > waiting items > conversation gone', () => {
  assert.deepEqual(channelStatus({ ...base, scripts: [script(1, 'login expired')], failStreak: 1, pendingCount: 3 }),
    { tone: 'error', key: 'ch.state.failed', params: { error: 'login expired' } })
  assert.equal(channelStatus({ ...base, scripts: [script(1, 'x')], failStreak: 3 }).key, 'ch.state.failStreak')
  assert.equal(channelStatus({ ...base, failStreak: 1 }).key, 'ch.state.failedNoText')
  assert.equal(channelStatus({ ...base, pendingCount: 2, session: { state: 'archived' } }).tone, 'pending')
  assert.equal(channelStatus({ ...base, session: { state: 'missing' }, lastWakeAt: 5 }).key, 'ch.session.missing')
})

test('a switched-off channel has no status line (its "Off" tag says it)', () => {
  assert.equal(channelStatus({ ...base, enabled: false, failStreak: 2 }), null)
})

test('copy exists in both languages; the old repeated per-card phrases are gone', () => {
  for (const k of ['ch.state.ok', 'ch.state.okConversation', 'ch.state.never', 'ch.state.pending', 'ch.state.failed', 'ch.state.failedNoText', 'ch.state.failStreak', 'ch.delete', 'ch.deleteHint']) {
    assert.ok(zh[k] && en[k], k)
  }
  for (const k of ['ch.scriptsLastOk', 'ch.lastWake', 'ch.neverWoken', 'ch.builtinProbe', 'ch.noScripts']) assert.equal(zh[k], undefined, k)
})

test('row layout: list, switch beside the name, delete only in the editor', async () => {
  const src = await readFile(new URL('../client/src/admin/sections/Channels.jsx', import.meta.url), 'utf8')
  const card = src.slice(src.indexOf('function ChannelCard('), src.indexOf('function DeleteChannel('))
  assert.doesNotMatch(card, /deleteChannel|common\.delete/, 'no delete button on the row')
  assert.match(card, /<Switch /)
  assert.match(src, /<ul className="tda-ch-list">/)
  assert.match(src, /<DeleteChannel\s/)
  const css = await readFile(new URL('../client/src/styles/admin.css', import.meta.url), 'utf8')
  assert.match(css, /\.tda-ch-card \{[^}]*display: flex;[^}]*min-height: 48px;/)
  assert.match(css, /\.tda-ch-card-status \{[^}]*text-overflow: ellipsis;[^}]*white-space: nowrap;/)
  assert.match(css, /\.tda-ch-card-status\[data-tone='error'\] \{[^}]*-webkit-line-clamp: 2;/)
})
