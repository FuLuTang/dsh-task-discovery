import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hoverDecision } from '../client/src/dock/row-layout.js'
import { channelOpenTarget } from '../client/src/admin/channel-open.js'
import { PREVIEW_STORAGE_KEY, createPreviewSource, parsePreviewFlag, sampleItems } from '../client/src/dock/preview.js'
import { visibleItems } from '../client/src/api/feed-state.js'
import en from '../client/src/i18n/en.js'
import zh from '../client/src/i18n/zh.js'
import { PROBLEM_CODES, problemKey } from '../client/src/i18n/problems.js'
import { hasLinks } from '../client/src/dock/inline-links.js'

test('hover expands immediately, but never from ↗ / × or over the expanded entry', () => {
  assert.equal(hoverDecision({ index: 1, onAction: false, shownIndex: -1 }), 'expand')
  assert.equal(hoverDecision({ index: 1, onAction: true, shownIndex: -1 }), 'none')
  assert.equal(hoverDecision({ index: 1, onAction: false, shownIndex: 1 }), 'none')
  assert.equal(hoverDecision({ index: null, onAction: false, shownIndex: -1 }), 'none')
  assert.equal(hoverDecision({ index: Number.NaN, onAction: false, shownIndex: -1 }), 'none')
})

test('channel open target: subagent address, legacy id, or nothing', () => {
  assert.deepEqual(channelOpenTarget({ parentSessionId: 'p', childSessionId: 'c' }), { parentSessionId: 'p', childSessionId: 'c', mode: 'continuable' })
  assert.deepEqual(channelOpenTarget({ parentSessionId: 'p', childSessionId: 'c', mode: 'one-shot' }).mode, 'one-shot')
  assert.equal(channelOpenTarget({ sessionId: 's' }), 's')
  assert.equal(channelOpenTarget({ parentSessionId: 'p' }), null)
  assert.equal(channelOpenTarget(null), null)
})

test('preview samples cover a link + emoji, a long title and a built-in icon, all marked as samples', () => {
  const items = sampleItems(k => en[k] ?? k, 0)
  assert.equal(items.length, 3)
  assert.ok(items.every(item => item.sample === true && item.id.startsWith('preview:')))
  assert.ok(hasLinks(en['preview.item1.title']) && /\p{Extended_Pictographic}/u.test(items[0].icon))
  assert.ok(items[1].title.length > 60)
  assert.equal(items[2].icon, 'calendar')
  // Same shape as real items: the dock's cap still applies.
  assert.equal(visibleItems({ state: 'ok', max: 3, items }, new Set()).length, 3)
  for (const n of [1, 2, 3]) for (const f of ['title', 'prompt', 'channel']) assert.ok(en[`preview.item${n}.${f}`] && zh[`preview.item${n}.${f}`])
})

test('preview flag is browser-local and survives a reload', () => {
  const memory = new Map()
  const storage = { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v), removeItem: k => memory.delete(k) }
  const a = createPreviewSource(storage)
  let calls = 0
  const off = a.subscribe(() => { calls += 1 })
  assert.equal(a.getSnapshot(), false)
  a.set(true)
  assert.equal(memory.get(PREVIEW_STORAGE_KEY), '1')
  assert.equal(createPreviewSource(storage).getSnapshot(), true)
  a.set(false)
  assert.equal(memory.has(PREVIEW_STORAGE_KEY), false)
  assert.equal(calls, 2)
  off()
  assert.equal(parsePreviewFlag('true'), false)
  const broken = createPreviewSource({ getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') }, removeItem() {} })
  broken.set(true)
  assert.equal(broken.getSnapshot(), true, 'private mode keeps the flag for this page')
})

test('revision-3 states, reasons and problem codes have both languages', () => {
  assert.ok(PROBLEM_CODES.includes('main-missing'))
  assert.ok(en[problemKey('main-missing')] && zh[problemKey('main-missing')])
  const keys = [
    ...['ok', 'never-created', 'archived', 'workspace-missing', 'log-missing'].map(s => `main.state.${s}`),
    ...['running', 'busy', 'unconfigured', 'main-missing', 'nothing', 'gone', 'unsupported', 'stopped', 'disabled', 'error'].map(r => `ch.wakeReason.${r}`),
    'banner.runReason.main-missing', 'main.create', 'main.recreate', 'main.archivedNote', 'hint.mainMissing',
    'banner.setup.mainNever', 'banner.frozen.title', 'banner.frozen.body', 'settings.after.create', 'settings.mainModel.syncNote', 'settings.channelModel.syncNote', 'ch.model.syncNote',
    'preview.label', 'preview.badge', 'ch.wake', 'ch.wakeHint', 'ch.open', 'ch.session.archived',
  ]
  for (const key of keys) assert.ok(key in en && key in zh, key)
  // No user-facing text still describes the removed report/hidden-session mechanism.
  for (const [key, value] of Object.entries(zh)) assert.ok(!/汇报|隐藏会话/.test(value), `${key}: ${value}`)
  for (const [key, value] of Object.entries(en)) assert.ok(!/\breports?\b|hidden session/i.test(value), `${key}: ${value}`)
})

import { notStartedKey } from '../client/src/admin/reasons.js'
import { mainHintKey } from '../client/src/dock/main-hint.js'

test('"did not start" reasons follow the actual missing piece', () => {
  assert.equal(notStartedKey('banner.runReason', 'unconfigured', [{ code: 'no-main-model' }]), 'banner.runReason.unconfigured-models')
  assert.equal(notStartedKey('ch.wakeReason', 'unconfigured', [{ code: 'main-missing' }]), 'ch.wakeReason.main-missing')
  assert.equal(notStartedKey('ch.wakeReason', 'unconfigured', []), 'ch.wakeReason.unconfigured')
  assert.equal(notStartedKey('ch.wakeReason', 'busy', [{ code: 'main-missing' }]), 'ch.wakeReason.busy')
  assert.equal(notStartedKey('ch.wakeReason', undefined, []), null)
  for (const k of ['banner.runReason.unconfigured-models', 'ch.wakeReason.unconfigured-models']) assert.ok(en[k] && zh[k], k)
})

test('main-missing hint wording per state', () => {
  for (const s of ['never-created', 'archived', 'workspace-missing', 'log-missing']) {
    const key = mainHintKey(s)
    assert.notEqual(key, 'hint.mainMissing')
    assert.ok(en[key] && zh[key], key)
  }
  assert.equal(mainHintKey(null), 'hint.mainMissing')
  assert.ok(zh['hint.main.never-created'].startsWith('还差一步'))
  for (const k of ['preview.close', 'preview.bannerNote', 'main.exists', 'main.createFailed', 'main.effect.takeover', 'settings.model.synced', 'settings.mainModel.syncNote', 'settings.channelModel.syncNote']) assert.ok(en[k] && zh[k], k)
})

import { createFeedback, mainBusy } from '../client/src/admin/kickoff.js'

test('creation feedback follows kickoff and tolerates unknown values', () => {
  assert.equal(createFeedback({ sessionId: 's', kickoff: 'started' }).key, 'main.createdKickoff')
  assert.equal(createFeedback({ sessionId: 's', kickoff: 'deferred' }).key, 'main.createdDeferred')
  assert.equal(createFeedback({ sessionId: 's', kickoff: 'something-new' }).key, 'main.created')
  assert.equal(createFeedback({ sessionId: 's' }).key, 'main.created')
  assert.equal(createFeedback(null).key, 'main.created')
  for (const k of ['main.createdKickoff', 'main.createdDeferred', 'main.created', 'main.effect.kickoffFirst', 'main.effect.kickoffAgain', 'banner.mainBusy']) assert.ok(en[k] && zh[k], k)
  assert.equal(mainBusy({ state: 'ok', busy: true }), true)
  assert.equal(mainBusy({ state: 'ok' }), false)
  assert.equal(mainBusy(null), false)
})
