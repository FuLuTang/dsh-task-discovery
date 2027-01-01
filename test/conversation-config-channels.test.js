import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  filterSessions, initialWatermark, advanceWatermark, zeroCostSignals, conversationAnchorStates,
} from '../host/core/conversation-filter.js'
import { DEFAULT_CONFIG, applyConfigPatch, normalizeConfig, computeConfigState, validateConfigValue, CONFIG_KEYS, INTENSITY_PRESETS, INTENSITY_KEYS } from '../host/core/config-schema.js'
import { validateChannelFields, newChannel, builtinConversationChannel, toChannelView, isAbsolutePathString } from '../host/core/channels.js'
import { MINUTE } from '../host/core/util.js'
import { createConfigService } from '../host/config.js'
import { createStore, createMemoryBackend } from '../host/store.js'

const NOW = 1_760_000_000_000
const sess = (id, over = {}) => ({ id, origin: null, parentSessionId: null, workspaceId: null, running: false, archived: false, lastEventAt: NOW - 60 * MINUTE, revision: 'r1', ...over })

test('filterSessions applies every exclusion', () => {
  const sessions = [
    sess('own'), sess('sub', { origin: 'subagent' }), sess('side', { origin: 'side' }), sess('child', { parentSessionId: 'x' }),
    sess('exc', { workspaceId: 'wx' }), sess('arch', { archived: true }), sess('run', { running: true }),
    sess('recent', { lastEventAt: NOW - 29 * MINUTE }), sess('never', { lastEventAt: null }), sess('same'),
    sess('ok1', { workspaceId: 'wy' }), sess('ok2', { revision: 'r2' }), sess('quiet30', { lastEventAt: NOW - 30 * MINUTE }),
  ]
  const r = filterSessions({ sessions, ownSessionIds: ['own'], excludedWorkspaceIds: ['wx'], watermark: { same: 'r1', ok2: 'r1' }, now: NOW })
  assert.deepEqual(r.candidates.map((s) => s.id), ['ok1', 'ok2', 'quiet30'])
  assert.deepEqual(Object.fromEntries(r.skipped.map((s) => [s.id, s.reason])), {
    own: 'own', sub: 'subagent', side: 'side', child: 'child', exc: 'excluded-workspace', arch: 'archived', run: 'running', recent: 'recent', never: 'recent', same: 'unchanged',
  })
})

test('watermarks start at now and advance', () => {
  const s = [sess('a'), sess('b', { revision: null })]
  assert.deepEqual(initialWatermark(s), { a: 'r1', b: null })
  const first = filterSessions({ sessions: s, ownSessionIds: [], excludedWorkspaceIds: [], watermark: initialWatermark(s), now: NOW })
  assert.equal(first.candidates.length, 0, 'no backfill')
  assert.deepEqual(advanceWatermark({ a: 'r1' }, [sess('a', { revision: 'r9' })]), { a: 'r9' })
})

test('zero-cost signals', () => {
  assert.deepEqual(zeroCostSignals([{ type: 'turn/start', at: 1 }, { type: 'user', at: 1, text: 'hi' }]), { unclosedTurn: true })
  assert.deepEqual(zeroCostSignals([
    { type: 'turn/start', at: 1 }, { type: 'user', at: 1, text: 'x' }, { type: 'assistant', at: 2, text: 'Shall I?' }, { type: 'turn/end', at: 3 },
  ]), { unclosedTurn: false }, 'a trailing question is not guessed at: the channel reads the last exchange')
  assert.deepEqual(zeroCostSignals([]), { unclosedTurn: false })
  assert.deepEqual(zeroCostSignals([{ type: 'turn/end', at: 1 }]), { unclosedTurn: false })
})

test('conversation anchor states', () => {
  assert.deepEqual(conversationAnchorStates([{ externalId: 'a' }, { externalId: 'b' }, { externalId: 'c' }], { archivedIds: ['a'], existingIds: ['a', 'b'] }), { a: 'closed', b: 'unknown', c: 'closed' })
  assert.deepEqual(conversationAnchorStates([{ externalId: 'c' }], { archivedIds: [] }), { c: 'unknown' })
})

test('config: per-key validation, patch, normalize', () => {
  assert.equal(CONFIG_KEYS.length, Object.keys(DEFAULT_CONFIG).length)
  assert.equal(validateConfigValue('maxItems', 0).ok, false)
  assert.equal(validateConfigValue('maxItems', 2.5).ok, false)
  assert.equal(validateConfigValue('maxItems', '3').ok, false)
  for (const v of ['auto', 'zh', 'en', 'de', 'es', 'fr', 'ja', 'pt', 'ru']) assert.equal(validateConfigValue('outputLanguage', v).ok, true, v)
  for (const v of ['it', 'zh-CN', 'FR', '']) assert.equal(validateConfigValue('outputLanguage', v).ok, false, v)
  assert.equal(validateConfigValue('enabled', 1).ok, false)
  assert.equal(validateConfigValue('mainModel', { provider: 'x' }).ok, false)
  assert.deepEqual(validateConfigValue('mainModel', { provider: ' ds ', model: 'v4' }), { ok: true, value: { provider: 'ds', model: 'v4' } })
  for (const reasoningEffort of ['', ' ', null, 2]) assert.equal(validateConfigValue('channelModel', { provider: 'p', model: 'm', reasoningEffort }).ok, false)
  assert.equal(validateConfigValue('discoveryIntervalDays', 0).ok, true)
  assert.equal(validateConfigValue('nope', 1).ok, false)

  const ok = applyConfigPatch({ maxItems: 2, debug: true, enabled: true }, DEFAULT_CONFIG)
  assert.ok(ok.ok)
  assert.deepEqual(ok.changed.sort(), ['debug', 'maxItems'])
  const bad = applyConfigPatch({ maxItems: 2, foo: 1, listCap: -1 }, DEFAULT_CONFIG)
  assert.equal(bad.ok, false)
  assert.deepEqual(bad.errors.map((e) => e.key).sort(), ['foo', 'listCap'])
  assert.equal(applyConfigPatch([], DEFAULT_CONFIG).ok, false)

  const n = normalizeConfig({ maxItems: 5, listCap: 'x', junk: 1 })
  assert.equal(n.config.maxItems, 5)
  assert.equal(n.config.listCap, 6)
  assert.deepEqual(n.dropped.map((d) => d.key).sort(), ['junk', 'listCap'])
  assert.deepEqual(normalizeConfig(undefined).config, DEFAULT_CONFIG)
  assert.equal(normalizeConfig('x').dropped.length, 1)
  const legacy = normalizeConfig({ intensity: 'custom', scriptIntervalMin: 43, budgetDaily: 123 })
  assert.deepEqual([legacy.config.intensity, legacy.config.scriptIntervalMin, legacy.config.budgetUnits], ['balanced', 43, 5_330_000])
})

test('config: new keys and defaults', () => {
  assert.deepEqual(
    { listCap: DEFAULT_CONFIG.listCap, intensity: DEFAULT_CONFIG.intensity, conversationWakeHours: DEFAULT_CONFIG.conversationWakeHours, feedbackWakeHours: DEFAULT_CONFIG.feedbackWakeHours, guardCalls: DEFAULT_CONFIG.guardCalls, guardMin: DEFAULT_CONFIG.guardMin },
    { listCap: 6, intensity: 'balanced', conversationWakeHours: 6, feedbackWakeHours: 6, guardCalls: 100, guardMin: 40 },
  )
  for (const k of ['eventTtlDays', 'budgetChannelCalls', 'budgetChannelMin', 'budgetMainCalls', 'budgetMainMin', 'budgetDiscoveryCalls', 'budgetDiscoveryMin']) {
    assert.ok(!(k in DEFAULT_CONFIG), k)
    assert.equal(validateConfigValue(k, 1).ok, false, k)
  }
  for (const k of INTENSITY_KEYS) assert.equal(DEFAULT_CONFIG[k], INTENSITY_PRESETS.balanced[k], 'defaults = balanced')
  assert.equal(validateConfigValue('intensity', 'turbo').ok, false)
})

test('config: intensity rules', () => {
  const r1 = applyConfigPatch({ intensity: 'active' }, DEFAULT_CONFIG)
  assert.ok(r1.ok)
  for (const k of INTENSITY_KEYS) assert.equal(r1.config[k], INTENSITY_PRESETS.active[k], k)
  assert.equal(r1.config.budgetUnits, DEFAULT_CONFIG.budgetUnits)
  assert.equal(r1.config.intensity, 'active')
  const r2 = applyConfigPatch({ intensity: 'frugal', budgetUnits: 5, maxItems: 2 }, DEFAULT_CONFIG)
  assert.equal(r2.config.budgetUnits, 5, 'explicit budget applies with preset')
  assert.equal(r2.config.maxItems, 2, 'other keys still apply')
  const r3 = applyConfigPatch({ scriptIntervalMin: 45 }, DEFAULT_CONFIG)
  assert.equal(r3.config.intensity, 'balanced')
  assert.ok(!r3.changed.includes('intensity'))
  const r4 = applyConfigPatch({ scriptIntervalMin: 60, maxItems: 2 }, DEFAULT_CONFIG)
  assert.equal(r4.config.intensity, 'balanced', 'unchanged value is not a change')
  assert.deepEqual(r4.config.paceOverrides, ['scriptIntervalMin'], 'explicit same-value UI edit disables automatic pacing')
  const r4b = applyConfigPatch({ scriptIntervalMin: 45 }, r4.config)
  assert.deepEqual(r4b.config.paceOverrides, ['scriptIntervalMin'])
  const reset = applyConfigPatch({ intensity: 'balanced' }, r4.config)
  assert.deepEqual(reset.config.paceOverrides, [], 'selecting the same preset restores every pacing field')
  const oneRestored = applyConfigPatch({ restorePace: 'scriptIntervalMin' }, r4.config)
  assert.deepEqual(oneRestored.config.paceOverrides, [])
  assert.equal(oneRestored.config.scriptIntervalMin, 60)
  assert.equal(applyConfigPatch({ paceOverrides: ['scriptIntervalMin'] }, DEFAULT_CONFIG).ok, false, 'override markers are service-owned')
  assert.deepEqual(normalizeConfig({ intensity: 'balanced', scriptIntervalMin: 60 }).config.paceOverrides, [])
  assert.deepEqual(normalizeConfig({ intensity: 'balanced', scriptIntervalMin: 45 }).config.paceOverrides, ['scriptIntervalMin'], 'legacy deviations are treated as manual')
  const r5 = applyConfigPatch({ maxItems: 2 }, DEFAULT_CONFIG)
  assert.equal(r5.config.intensity, 'balanced')
  const r6 = applyConfigPatch({ budgetUnits: 50 }, DEFAULT_CONFIG)
  assert.deepEqual([r6.config.intensity, r6.config.budgetUnits, r6.config.scriptIntervalMin], ['balanced', 50, 60])
  const r7 = applyConfigPatch({ intensity: 'active' }, { ...DEFAULT_CONFIG, budgetUnits: 50 })
  assert.deepEqual([r7.config.intensity, r7.config.budgetUnits, r7.config.scriptIntervalMin], ['active', 50, 30])
  assert.equal(applyConfigPatch({ intensity: 'active', budgetUnits: -1 }, DEFAULT_CONFIG).ok, false, 'invalid ignored keys still rejected')
})

test('config: telemetry defaults, persistence, and UI-only override', async () => {
  const { defaultTelemetryLevel } = await import('../host/core/telemetry-default.js')
  assert.equal(defaultTelemetryLevel({ env: {}, timeZone: 'Europe/Paris', language: 'en-US' }), 1)
  assert.equal(defaultTelemetryLevel({ env: {}, timeZone: 'UTC', language: 'fr-FR' }), 1)
  assert.equal(defaultTelemetryLevel({ env: {}, timeZone: 'UTC', language: 'zh-CN' }), 2)
  assert.equal(defaultTelemetryLevel({ env: { DO_NOT_TRACK: '1' }, timeZone: 'America/New_York', language: 'en-US' }), 1)
  assert.equal(defaultTelemetryLevel({ env: { DSH_TELEMETRY_MODE: 'DISABLED' }, timeZone: 'America/New_York', language: 'en-US' }), 1)

  let raw = { maxItems: 2 }
  const writes = []
  const backend = { read: () => raw, write: async (next, meta) => { raw = next; writes.push(meta) }, subscribe: () => () => {} }
  const config = createConfigService({ backend, telemetryDefault: () => 1 })
  assert.equal(config.get().telemetryLevel, 1)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(raw.telemetryUserSet, false)
  assert.ok(writes.length)
  await assert.rejects(config.update({ telemetryLevel: 3 }, { actor: 'main-agent' }), /settings UI/)
  await config.update({ telemetryLevel: 3 }, { actor: 'ui' })
  assert.equal(config.get().telemetryUserSet, true)
  config.close()
})

test('config: concurrent updates serialize against latest store config and recover after errors', async () => {
  const store = createStore({ backend: createMemoryBackend({ config: { ...DEFAULT_CONFIG, telemetryLevel: 2, telemetryUserSet: false } }) })
  await store.load()
  const config = createConfigService({ backend: (await import('../host/config.js')).storeConfigBackend(store) })

  await Promise.all([
    config.update({ telemetryLevel: 1 }, { actor: 'ui' }),
    config.update({ budgetUnits: 111 }, { actor: 'ui' }),
  ])
  assert.deepEqual([config.get().telemetryLevel, config.get().telemetryUserSet, config.get().budgetUnits], [1, true, 111])

  await Promise.all([
    config.update({ budgetUnits: 222 }, { actor: 'ui' }),
    config.update({ telemetryLevel: 3 }, { actor: 'ui' }),
  ])
  assert.deepEqual([config.get().telemetryLevel, config.get().telemetryUserSet, config.get().budgetUnits], [3, true, 222])

  const failed = config.update({ telemetryLevel: 4 }, { actor: 'ui' })
  const following = config.update({ budgetUnits: 333 }, { actor: 'ui' })
  await assert.rejects(failed, /telemetryLevel/)
  await following
  assert.deepEqual([config.get().telemetryLevel, config.get().budgetUnits], [3, 333])
  config.close()
})

test('config: state and problems', () => {
  const m = { provider: 'p', model: 'm' }
  const full = { ...DEFAULT_CONFIG, mainModel: m, channelModel: m }
  assert.deepEqual(computeConfigState(DEFAULT_CONFIG).problems.map((p) => p.code), ['no-main-model', 'no-channel-model'])
  assert.equal(computeConfigState(DEFAULT_CONFIG).state, 'unconfigured')
  assert.deepEqual(computeConfigState({ ...DEFAULT_CONFIG, mainModel: m }).problems.map((p) => p.code), ['no-channel-model'])
  assert.deepEqual(computeConfigState(full), { state: 'ok', problems: [] })
  assert.deepEqual(computeConfigState({ ...full, enabled: false }), { state: 'disabled', problems: [] })
  assert.deepEqual(computeConfigState({ ...DEFAULT_CONFIG, enabled: false }).state, 'disabled')
  const unavailable = computeConfigState(full, { modelAvailable: (r) => r.model !== 'm' })
  assert.equal(unavailable.state, 'error')
  assert.equal(unavailable.problems.filter((p) => p.code === 'model-unavailable').length, 2)
  assert.equal(computeConfigState(full, { presetFailed: true }).problems[0].code, 'preset-failed')
  const store = computeConfigState({ ...full, enabled: false }, { storeFailed: true, storeError: 'bad file' })
  assert.deepEqual(store, { state: 'error', problems: [{ code: 'store-failed', message: 'bad file' }] })
  assert.equal(computeConfigState(full, { fatalError: 'boom' }).state, 'error')
  const sb = computeConfigState(full, { needsSandbox: true, sandboxAvailable: false })
  assert.equal(sb.state, 'ok')
  assert.deepEqual(sb.problems.map((p) => p.code), ['sandbox-unavailable'])
  assert.equal(computeConfigState(full, { needsSandbox: false, sandboxAvailable: false }).problems.length, 0)
})

test('channel field validation', () => {
  let n = 0
  const newScriptId = () => `sc_${++n}`
  const good = validateChannelFields({
    name: ' Mail ', icon: 'mail', instructions: 'x', tools: ['web_fetch', 'web_fetch'], shell: false, passEnv: ['GH_TOKEN'],
    model: null, minWakeIntervalMin: 30, enabled: true, scripts: [{ argv: ['node', 'a.js'] }, { id: 'b', argv: ['gh'], mode: 'snapshot', timeoutSec: 10 }],
    writablePaths: ['/home/u/notes', '/home/u/notes', 'C:\\Users\\u'],
  }, { partial: false, newScriptId })
  assert.ok(good.ok)
  assert.equal(good.fields.name, 'Mail')
  assert.deepEqual(good.fields.tools, ['web_fetch'])
  assert.deepEqual(good.fields.writablePaths, ['/home/u/notes', 'C:\\Users\\u'])
  assert.equal(validateChannelFields({ tools: null }, { partial: true, newScriptId }).fields.tools, null)
  assert.equal(newChannel({ id: 'n', fields: {}, now: NOW }).tools, null, 'default: no restriction')
  assert.deepEqual(newChannel({ id: 'n', fields: {}, now: NOW }).writablePaths, [])
  for (const icon of ['📬', 'git-pull-request', 'unknown-icon']) assert.ok(validateChannelFields({ icon }, { partial: true, newScriptId }).ok, icon)
  for (const wp of [['relative/dir'], ['/ok', 'x'], '/a', [''], ['/a\0b']]) assert.equal(validateChannelFields({ writablePaths: wp }, { partial: true, newScriptId }).ok, false, JSON.stringify(wp))
  assert.ok(isAbsolutePathString('\\\\server\\share'))
  assert.equal(isAbsolutePathString('\\foo'), false)
  assert.equal(good.fields.scripts[0].id, 'sc_1')
  assert.equal(good.fields.scripts[0].timeoutSec, 60)
  assert.equal(validateChannelFields({}, { partial: false, newScriptId }).ok, false, 'name required on create')
  assert.ok(validateChannelFields({}, { partial: true, newScriptId }).ok)
  const bad = validateChannelFields({
    name: 'x', icon: '', tools: ['a b'], shell: 'yes', passEnv: ['1X'], model: { provider: 'p' }, minWakeIntervalMin: -1, enabled: 1,
    scripts: [{ argv: [] }, { argv: ['x'], mode: 'stream' }, { argv: ['x'], timeoutSec: 0 }, { id: 'd', argv: ['x'] }, { id: 'd', argv: ['y'] }], deleted: true,
  }, { partial: true, newScriptId })
  assert.equal(bad.ok, false)
  const fields = bad.errors.map((e) => e.field)
  for (const f of ['icon', 'tools', 'shell', 'passEnv', 'model', 'minWakeIntervalMin', 'enabled', 'scripts[0]', 'scripts[1]', 'scripts[2]', 'scripts[4].id', 'deleted']) assert.ok(fields.includes(f), f)

  // runtime fields survive an edit that keeps argv/mode; reset when argv changes
  const existing = newChannel({ id: 'c', fields: { name: 'c', scripts: [{ id: 'k', argv: ['a'], mode: 'json', description: '', timeoutSec: 60, progress: { p: 1 }, lastRunAt: 5, lastError: 'e' }] }, now: NOW })
  const same = validateChannelFields({ scripts: [{ id: 'k', argv: ['a'], description: 'new' }] }, { partial: true, existing, newScriptId })
  assert.deepEqual(same.fields.scripts[0].progress, { p: 1 })
  const changed = validateChannelFields({ scripts: [{ id: 'k', argv: ['b'] }] }, { partial: true, existing, newScriptId })
  assert.equal(changed.fields.scripts[0].progress, null)
  assert.equal(changed.fields.scripts[0].lastRunAt, 5)

  const conv = builtinConversationChannel(NOW)
  assert.equal(conv.builtin, 'conversation')
  assert.equal(validateChannelFields({ scripts: [{ argv: ['x'] }] }, { partial: true, existing: conv, newScriptId }).ok, false)
  const view = toChannelView({ ...conv, pending: [/** @type {any} */ ({})] })
  assert.equal(view.pendingCount, 1)
  assert.ok(!('deleted' in view) && !('pending' in view))
})
