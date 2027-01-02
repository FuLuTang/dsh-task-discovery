import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { createStore, createMemoryBackend } from '../host/store.js'
import { createConfigService, storeConfigBackend } from '../host/config.js'
import { createTelemetry } from '../host/telemetry.js'
import { batches, environment } from '../host/core/telemetry-bundle.js'
import { defaultTelemetryLevel, gdprZone } from '../host/core/telemetry-default.js'
import { DAY, HOUR } from '../host/core/util.js'
import * as ops from '../host/ops.js'

async function setup(t, level = 2, extra = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'td-telemetry-'))
  const clock = { at: Date.UTC(2026, 11, 31, 12) }
  const now = () => clock.at
  const store = createStore({ backend: createMemoryBackend({ config: { telemetryLevel: level, telemetryUserSet: true } }), now })
  await store.load()
  await ops.ensureBuiltinChannelsOp(store)
  const config = createConfigService({ backend: storeConfigBackend(store) })
  const posts = []
  const fetcher = async (url, opts) => {
    assert.equal(url, 'https://eu.i.posthog.com/batch/')
    assert.equal(opts.headers['Content-Encoding'], 'gzip')
    const { batch } = JSON.parse(gunzipSync(opts.body))
    posts.push(batch)
    return { ok: true }
  }
  const read = async () => JSON.parse(await readFile(join(dir, 'telemetry.json'), 'utf8'))
  const start = async () => {
    const service = createTelemetry({ dir, now, store, config, tz: 0, version: '0.5.2', fetcher, ...extra })
    await service.start()
    await service.tick()
    return service
  }
  const service = await start()
  t.after(async () => { await service.stop(); config.close(); await store.close(); await rm(dir, { recursive: true, force: true }) })
  const add = async () => {
    const res = await ops.createEventOp(store, { scope: 'global', config: config.get(), turnSource: 'review', input: { title: 'Private title', detail: 'Private detail', prompt: 'NEVER_SEND', kind: 'discovery', trigger: 'incoming', urgency: 'this_week', action: 'submit', icon: 'mail', channelId: 'conversation' } })
    assert.equal(res.ok, true)
    return res.event
  }
  return { service, clock, config, store, posts, read, start, add, dir }
}
const daily = batch => batch.find(e => e.event === 'td_day_bundle').properties

test('默认档位和环境字段复用地区判定，时区原文不能穿过白名单', () => {
  for (const [timeZone, language, zone] of [['Europe/Paris', 'zh', 'eea_uk_ch'], ['Etc/UTC', 'fr-FR', 'utc_eu_lang'], ['UTC', 'zh', 'other'], ['Asia/Shanghai', 'fr', 'other']]) {
    const facts = { timeZone, language, env: {} }
    assert.equal(gdprZone(facts), zone)
    assert.equal(defaultTelemetryLevel(facts), zone === 'other' ? 2 : 1)
    assert.equal(environment({ gdprZone: zone }).gdpr_zone, zone)
  }
  assert.equal(environment({ gdprZone: 'Europe/Paris' }).gdpr_zone, 'other')
})

test('关闭时无标识、队列或网络，切换到关闭立即清空', async t => {
  let ids = 0, requests = 0
  const { service, config, clock, read, add } = await setup(t, 1, { uuid: () => { ids++; return 'd934bfbb-8882-4c65-a050-e7d5c48af2fb' }, fetcher: () => { requests++ } })
  await service.observe(await add(), { action: 'seen' })
  service.turn({ origin: 'channel', calls: 8 })
  clock.at += DAY
  await service.tick()
  assert.equal(ids, 0)
  await assert.rejects(read(), { code: 'ENOENT' })
  await config.update({ telemetryLevel: 2 }); await service.saved()
  assert.equal(ids, 1)
  assert.ok((await read()).id)
  await config.update({ telemetryLevel: 1 }); await service.saved()
  await assert.rejects(read(), { code: 'ENOENT' })
  assert.equal(requests, 0)
})

test('关闭遥测时跨日真实可见仍生效，点击反馈送达后只补一次发送事实', async t => {
  const { clock, store, read, add, posts, service } = await setup(t, 1)
  const { id } = await add()
  const first = clock.at
  const seen = () => ops.observeOp(store, { id, action: 'seen', tz: () => 0 })
  await seen(); await seen()
  assert.equal(store.getEvent(id).shownDays, 1)
  clock.at += DAY; await seen()
  assert.equal(store.getEvent(id).firstShownAt, first)
  assert.equal(store.getEvent(id).lastShownAt, clock.at)
  assert.equal(store.getEvent(id).shownDays, 2)
  await ops.transitionEventOp(store, { id, to: 'clicked', workspaceId: 'ws' })
  await ops.clearQueuesOp(store, { feedback: true })
  const send = { id, action: 'sent', sent: true, sent_chars_added: 0, sent_chars_removed: 0 }
  await ops.observeOp(store, send); await ops.observeOp(store, { ...send, sent_chars_added: 99 })
  const queue = store.getState().feedbackQueue
  assert.equal(queue.length, 1); assert.equal(queue[0].sentOnly, true)
  assert.equal(queue[0].sent_chars_added, 0); assert.equal(queue[0].workspaceId, 'ws')
  await service.tick(); assert.deepEqual(posts, []); await assert.rejects(read(), { code: 'ENOENT' })
})

test('开档不追溯关档看到的五天；开档后只计两天，重复观测不重复计天数', async t => {
  const { service, clock, store, posts, config, add } = await setup(t, 1)
  const a = await add(), b = await add()
  for (let i = 0; i < 5; i++) {
    await ops.recordShownOp(store, { ids: [a.id, b.id], tz: 0 }); clock.at += DAY
  }
  await config.update({ telemetryLevel: 2 })
  await ops.transitionEventOp(store, { id: a.id, to: 'clicked' })
  for (let i = 0; i < 2; i++) {
    await service.observe(b, { action: 'seen' }); await service.observe(b, { action: 'seen' })
    if (!i) { clock.at += DAY; await service.tick() }
  }
  await ops.transitionEventOp(store, { id: b.id, to: 'clicked' })
  clock.at += DAY; await service.tick()
  assert.equal(store.getEvent(a.id).shownDays, 5)
  assert.equal(daily(posts[0]).items[0].shownDays, '0')
  assert.equal(daily(posts[1]).items[0].shownDays, '2_3')
  assert.equal(daily(posts[1]).items[0].seen_count, 4)
})

test('2→3→2 保留未发里程碑，已发不重播，不保留原包与身份', async t => {
  const { service, clock, config, posts, read } = await setup(t, 2, { redactor: {} })
  service.milestone('setup_success'); service.turn({ origin: 'review', calls: 5 })
  const id = (await read()).id
  await config.update({ telemetryLevel: 3 }); await config.update({ telemetryLevel: 2 })
  clock.at += DAY; await service.tick()
  assert.equal(posts[0].filter(e => e.properties.stage === 'setup_success').length, 1)
  assert.notEqual(daily(posts[0]).distinct_id, id); assert.equal(daily(posts[0]).calls, 0)
  await config.update({ telemetryLevel: 3 }); clock.at += DAY; await service.tick()
  assert.equal(posts[1].some(e => e.properties.stage === 'setup_success'), false)
})

test('重启后按前一天汇总，按月轮换，点击跨日只记一次 late_send，未知字段不出本机', async t => {
  const { service, clock, store, posts, read, start, add } = await setup(t)
  const e = await add()
  await service.observe(e, { action: 'seen' }); await service.observe(e, { action: 'seen' })
  await service.observe(e, { action: 'detail', detail_time: '3_10s' })
  await service.observe(e, { action: 'detail', detail_time: 'lt_1s' })
  await ops.transitionEventOp(store, { id: e.id, to: 'clicked' })
  service.turn({ at: clock.at, origin: 'review', calls: 4, input: 4000, stopped: 'guard', token: 'NEVER_SEND' })
  service.script({ channelId: 'conversation', failed: true, blocked: 'NEVER_SEND' })
  service.report('conversation')
  service.milestone('setup_success'); service.milestone('setup_success')
  await service.stop()
  const saved = await read()
  assert.doesNotMatch(JSON.stringify(saved), /Private|NEVER_SEND/)
  assert.equal(posts.length, 0)
  clock.at += DAY
  const next = await start()
  t.after(() => next.stop())
  assert.notEqual(saved.id, (await read()).id)
  assert.equal(posts.length, 1)
  assert.equal(posts[0].filter(e => e.properties.stage === 'setup_success').length, 1)
  for (const { properties: p } of posts[0]) {
    assert.equal(p.gdpr_zone, gdprZone())
    assert.ok(!('timeZone' in p))
    assert.equal(p.$geoip_disable, true); assert.equal(p.$process_person_profile, false)
    assert.equal(p.distinct_id, saved.id)
  }
  const d = daily(posts[0])
  assert.equal(d.discovery_seen, 1); assert.equal(d.discovery_clicked, 1)
  assert.equal(d.items[0].detail_time, '3_10s'); assert.equal(d.items[0].sent_delay, 'not_sent')
  assert.equal(d.items[0].origin, 'review'); assert.equal(d.items[0].scope, 'global')
  assert.equal(d.guards, 1); assert.equal(d.calls_by_origin.review, 4)
  assert.equal(d.script_failures, 1); assert.equal(d.channels.find(c => c.kind === 'conversation').reports, 1)
  assert.doesNotMatch(JSON.stringify(posts), new RegExp(`Private|NEVER_SEND|${e.id}|texts|turns`))
  const sent = { action: 'sent', sent: true, sent_delay: 'gte_5m', sent_chars_added: 9, sent_chars_removed: 3 }
  await next.observe(store.getEvent(e.id), sent)
  await next.observe(store.getEvent(e.id), { ...sent, sent_chars_added: 100 })
  clock.at += DAY; await next.tick()
  const late = daily(posts[1])
  assert.equal(late.discovery_clicked, 0); assert.equal(late.items.length, 1)
  assert.equal(late.items[0].outcome, 'late_send'); assert.equal(late.items[0].sent_chars_added, 9)
  assert.equal(late.items[0].sent_delay, 'gte_5m'); assert.equal(late.items[0].trigger, 'incoming')
  await next.stop()
})

test('日包分别记录仅点踩、仅打开标题链接、打开后点踩及打开后发送', async t => {
  const { service, clock, store, posts, add } = await setup(t)
  const open = async e => {
    await ops.observeOp(store, { id: e.id, action: 'link_click' })
    await service.observe(e, { action: 'link_click' })
  }
  const dislike = async e => {
    await ops.transitionEventOp(store, { id: e.id, to: 'skipped', reason: 'not-interested' })
    await ops.reasonOp(store, { id: e.id, reason: 'not_important' })
  }
  await dislike(await add())
  const active = await add()
  await open(active)
  const down = await add()
  await ops.observeOp(store, { id: down.id, action: 'link_click' })
  await dislike(down)
  // The link request read an active item, but its telemetry callback ran after the skip.
  await service.observe(down, { action: 'link_click' })
  const sent = await add()
  await open(sent)
  await ops.transitionEventOp(store, { id: sent.id, to: 'clicked' })
  await service.observe(store.getEvent(sent.id), { action: 'sent', sent: true, sent_delay: 'lt_30s' })
  clock.at += DAY
  await service.tick()
  const d = daily(posts[0])
  assert.equal(d.link_clicks, 3)
  assert.equal(d.discovery_disliked, 2)
  assert.equal(store.getEvent(active.id).status, 'active')
  assert.deepEqual(d.items.map(i => [i.link_click, i.outcome, i.statusReason, i.downReason, i.sent_after_click]), [
    [false, 'not_interested', 'not-interested', 'not_important', false],
    [true, 'not_interested', 'not-interested', 'not_important', false],
    [true, 'clicked', 'unknown', 'unknown', true],
  ])
})

test('当天点踩立即记结局，原因合并；七天后仍只计快照，真正结束才记结局', async t => {
  const { service, clock, store, posts, read, add } = await setup(t)
  const e = await add(), second = await add()
  await ops.transitionEventOp(store, { id: e.id, to: 'skipped', reason: 'not-interested' })
  await service.saved()
  assert.equal((await read()).days['2026-12-31'].items[e.id].outcome, 'not_interested')
  await ops.reasonOp(store, { id: e.id, reason: 'done' })
  await service.observe(second, { action: 'seen' })
  await add()
  clock.at += 7 * DAY; await service.tick()
  const first = daily(posts[0]); assert.equal(first.discovery_disliked, 1); assert.equal(first.items.length, 1)
  assert.equal(first.items[0].downReason, 'done')
  clock.at += DAY; await service.tick()
  const active = daily(posts[1])
  assert.deepEqual(active.items, [])
  assert.deepEqual(active.active_snapshot, [{ age: '8_plus', trigger: 'incoming', action: 'submit', count: 2 }])
  assert.equal(active.active_unseen_7d, 1); assert.equal(active.active_seen_unacted, 1)
  assert.equal(store.getEvent(second.id).status, 'active')
  await service.observe(second, { action: 'seen' })
  await service.observe(second, { action: 'link_click' })
  await service.observe(second, { action: 'link_click' })
  service.count('clicks_new_chat'); service.count('clicks_existing_chat')
  await ops.transitionEventOp(store, { id: second.id, to: 'invalid', reason: 'closed-by-agent', closeReason: 'done' })
  clock.at += DAY; await service.tick()
  const end = daily(posts[2]); assert.equal(end.items.length, 1)
  assert.equal(end.items[0].verified_days, '8_plus'); assert.equal(end.items[0].seen_count, 2)
  assert.equal(end.items[0].close_reason, 'done'); assert.equal(end.items[0].outcome, 'closed_by_agent')
  assert.equal(end.items[0].link_click, true); assert.equal(end.discovery_clicked, 0)
  assert.equal(end.title_link_clicks, 2); assert.equal(end.link_clicks, 1)
  assert.equal(end.clicks_new_chat, 1); assert.equal(end.clicks_existing_chat, 1)
})

test('列表/池满与复推、线索转条目、空转、回顾和队列增量只计事实', async t => {
  const { service, clock, store, posts, config } = await setup(t)
  const create = input => ops.createEventOp(store, { scope: 'global', config: { ...config.get(), listCap: 1 }, input: { title: 'Private', prompt: 'Private', channelId: 'conversation', ...input } })
  const anchor = { externalId: 'Private' }
  const e = (await create({ anchor })).event
  assert.equal((await create({})).code, 'list-full')
  await ops.transitionEventOp(store, { id: e.id, to: 'skipped' })
  const next = (await create({ anchor })).event
  const lead = kind => ops.addLeadOp(store, { input: { question: 'Private', from: { kind, channelId: 'Private' } } })
  const l = await lead('channel')
  await ops.setLeadEventOp(store, { id: l.lead.id, eventId: next.id })
  for (let i = 0; i < 29; i++) await lead('main')
  assert.equal((await lead('main')).code, 'list-full')
  await ops.transitionEventOp(store, { id: next.id, to: 'clicked' })
  for (const n of [3, 0, 1]) await store.transact(tx => { tx.state.pendingRelaysDropped = tx.state.feedbackDropped = n })
  service.report('conversation', true); service.report('conversation', false)
  service.turn({ origin: 'review', reason: 'opening', calls: 5, reviewAsks: 2, stopped: 'guard', guard: 'time' })
  for (const k of ['Private', 'other_ws_open_failed', 'main_compactions', 'reserve_throttled']) service.count(k)
  clock.at += DAY; await service.tick()
  const d = daily(posts[0])
  assert.equal(d.list_full_rejects, 1); assert.equal(d.leads_full_hits, 1)
  assert.deepEqual(d.leads_added, { channel: 1, main: 29 }); assert.equal(d.leads_open, 30)
  assert.equal(d.items[1].recreated, true); assert.equal(d.items[1].from_lead, true)
  assert.equal(d.feedbackDropped, 4); assert.equal(d.pendingRelaysDropped, 4)
  assert.equal(d.channels.find(c => c.kind === 'conversation').quiet_reports, 1)
  assert.deepEqual(d.review_calls, { opening: 5 }); assert.equal(d.review_asks, 2)
  assert.equal(d.intensity, 'balanced'); assert.equal(d.budget_units, 13_000_000)
  for (const k of ['guard_time', 'other_ws_open_failed', 'main_compactions', 'reserve_throttled']) assert.equal(d[k], 1)
  assert.doesNotMatch(JSON.stringify(d), /Private|clean_status/)
})

test('接入卡：冷却不遮蔽达标数量，记录目击数与等待天数，不传会话', async t => {
  const { service, clock, store, posts } = await setup(t)
  const sightings = [9, 5, 0].map((days, i) => ({ at: clock.at - days * DAY, sessionId: `Private${i}` }))
  await store.transact(tx => {
    tx.putGap({ id: 'a', status: 'open', sightings })
    tx.putGap({ id: 'b', status: 'offered', offeredAt: clock.at, sightings })
  })
  clock.at += DAY; await service.tick()
  const d = daily(posts[0]); assert.equal(d.gaps_open, 1); assert.equal(d.gaps_ready, 1); assert.equal(d.gaps_offered_unseen, 1)
  await ops.respondGapOp(store, 'b', 'open')
  clock.at += DAY; await service.tick()
  assert.deepEqual(daily(posts[1]).gaps, [{ outcome: 'accepted', action: 'open', sightings_cnt: 3, wait_days: 9 }])
  assert.doesNotMatch(JSON.stringify(posts), /Private/)
})

for (const fail of [true, false]) test(`三档：模型${fail ? '失败不发文字' : '只发清洗结果'}，传输失败重试不重复清洗`, async t => {
  let cleaned = 0
  const posted = []
  const redactor = { local: row => row, async clean(rows) {
    cleaned++
    assert.equal(rows.length, 2)
    if (fail) throw new Error('model failure')
    return rows.map(() => ({ channel: 'clean', title: '[PERSON]', detail: '[PROJECT]', token: 'NEVER_SEND' }))
  } }
  const { service, clock, store, config, read, add } = await setup(t, 3, { redactor, fetcher: async (_, opts) => {
    posted.push(JSON.parse(gunzipSync(opts.body)).batch)
    return { ok: posted.length > 1 }
  } })
  for (const e of [await add(), await add()]) await ops.transitionEventOp(store, { id: e.id, to: 'clicked' })
  service.turn({ at: clock.at, origin: 'channel', calls: 3, secret: 'NEVER_SEND' })
  await service.saved(); const before = await read()
  clock.at += DAY; await service.tick(); await service.tick()
  assert.equal(posted.length, 1); assert.equal((await read()).id, before.id)
  clock.at += HOUR; await service.tick()
  assert.equal(cleaned, 1); assert.equal(posted.length, 2); assert.deepEqual(posted[0], posted[1])
  assert.doesNotMatch(JSON.stringify(posted), /Private|NEVER_SEND/)
  const d = daily(posted[0]); assert.equal(d.turns[0].calls, 3)
  assert.equal(d.clean_status, fail ? 'error' : 'success')
  if (fail) assert.ok(!('texts' in d)); else assert.equal(d.texts[0].title, '[PERSON]')
  await config.update({ telemetryLevel: 2 }); await service.saved()
  assert.doesNotMatch(JSON.stringify(await read()), new RegExp(`${before.id}|turns|texts`))
})

test('旧脱敏版本与无版本的已清洗/待清洗日包重启时仅丢文字，不重调模型', async t => {
  let calls = 0
  const redactor = { local: row => row, clean: async rows => { calls++; return rows } }
  const { service, clock, store, posts, read, start, add, dir } = await setup(t, 3, { redactor })
  await ops.transitionEventOp(store, { id: (await add()).id, to: 'clicked' })
  service.turn({ origin: 'review', calls: 4 })
  await service.stop()
  const spool = await read(), d = spool.days['2026-12-31']
  assert.ok(Number.isInteger(d.redactionVersion))
  spool.days = {}
  for (const [i, date] of ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30'].entries()) {
    const old = spool.days[date] = { ...d, date }
    if (i % 2) old.redactionVersion--; else delete old.redactionVersion
    if (i < 2) { old.cleaned = Object.values(old.texts); delete old.texts; old.cleanStatus = 'success' }
    old.retryAt = clock.at + HOUR
  }
  await writeFile(join(dir, 'telemetry.json'), JSON.stringify(spool))
  const next = await start(); t.after(() => next.stop())
  assert.doesNotMatch(JSON.stringify(await read()), /Private/)
  clock.at += HOUR; await next.tick()
  assert.equal(posts.length, 4); assert.equal(calls, 0)
  for (const batch of posts) {
    const p = daily(batch)
    assert.equal(p.turns[0].calls, 4); assert.equal(p.items[0].outcome, 'clicked')
    assert.equal(p.clean_status, 'invalid_output'); assert.ok(!('texts' in p))
  }
  await next.stop()
})

test('等待模型时关闭：取消清洗，迟到的结果不能发出或恢复队列', async t => {
  let release, begin
  const started = new Promise(resolve => { begin = resolve })
  const redactor = { local: row => row, clean: (_, signal) => new Promise(resolve => { release = resolve; begin(signal) }) }
  const { service, clock, store, config, read, posts, add } = await setup(t, 3, { redactor })
  await ops.transitionEventOp(store, { id: (await add()).id, to: 'clicked' })
  clock.at += DAY
  const job = service.tick()
  const signal = await started
  await config.update({ telemetryLevel: 1 }); await service.saved()
  assert.equal(signal.aborted, true)
  release([{ channel: '', title: 'late result', detail: '' }]); await job
  assert.equal(posts.length, 0)
  await assert.rejects(read(), { code: 'ENOENT' })
})

for (const level of [2, 3]) test(`档位 ${level} 发送四类原始 token 及用途，只有贡献更多附逐轮记录`, async t => {
  const { service, clock, posts } = await setup(t, level)
  service.turn({ origin: 'review', calls: 1, input: 7, cache: 120, cacheWrite: 5, output: 4 })
  service.turn({ origin: 'review', calls: 1, cacheWrite: 2, output: 1 })
  service.turn({ origin: 'channel', calls: 2, input: 11, cache: 1, output: 8 })
  clock.at += DAY
  await service.tick()
  const d = daily(posts[0])
  assert.deepEqual(d.tokens, { input: 18, cache_read: 121, cache_write: 7, output: 13 })
  assert.deepEqual(d.tokens_by_origin, {
    review: { input: 7, cache_read: 120, cache_write: 7, output: 5 },
    channel: { input: 11, cache_read: 1, cache_write: 0, output: 8 },
  })
  assert.ok(!('tokens_bucket' in d))
  if (level === 3) assert.deepEqual(d.turns.map(t => [t.cache, t.cacheWrite]), [[120, 5], [0, 2], [1, 0]])
  else assert.ok(!('turns' in d))
})

test('旧汇总不可反推，分用途只取白名单计数', async t => {
  const { read } = await setup(t)
  const day = (await read()).days['2026-12-31']
  delete day.tokensByOrigin
  day.tokens = 800
  assert.ok(!('tokens' in daily(batches(day)[0])))
  day.tokensByOrigin = { NEVER_SEND: { input: 7 }, ask: { cache_write: -1, output: 'NEVER_SEND', secret: 'NEVER_SEND' } }
  const [whole] = batches(day)
  assert.doesNotMatch(JSON.stringify(whole), /NEVER_SEND/)
  assert.deepEqual(daily(whole).tokens, { input: 0, cache_read: 0, cache_write: 0, output: 0 })
})

test('基础和贡献更多的日包、里程碑均只用系统时区名，取不到时省略', async t => {
  const { read } = await setup(t)
  const day = (await read()).days['2026-12-31']
  day.time_zone = 'NEVER_SEND'
  const zone = t.mock.method(Intl.DateTimeFormat.prototype, 'resolvedOptions', () => ({ timeZone: 'Asia/Shanghai' }))
  for (const level of [2, 3]) {
    const [events] = batches({ ...day, level, turns: [] })
    assert.deepEqual(new Set(events.map(e => e.event)), new Set(['td_milestone', 'td_day_bundle']))
    for (const { properties } of events) {
      assert.equal(properties.time_zone, 'Asia/Shanghai')
      assert.ok(!('utc_offset' in properties))
    }
  }
  for (const missing of [() => ({}), () => { throw new Error('unavailable') }]) {
    zone.mock.mockImplementation(missing)
    for (const event of batches(day).flat()) assert.ok(!('time_zone' in event.properties))
  }
})

test('大包拆分后按白名单剥离未知字段，保留每行一次和首片总计', async t => {
  const { read } = await setup(t)
  const day = (await read()).days['2026-12-31']
  day.schema = 'NEVER_SEND'
  const [whole] = batches(day)
  assert.equal(daily(whole).schema, 2)
  assert.ok(whole.some(e => e.event === 'td_milestone'))
  for (const e of whole) if (e.event === 'td_milestone') assert.ok(!('schema' in e.properties))
  for (let i = 0; i < 1800; i++) day.items[i] = { trigger: 'NEVER_SEND', prompt: 'NEVER_SEND', outcome: 'clicked', kind: 'discovery' }
  const chunks = batches(day)
  assert.ok(chunks.length > 1)
  assert.equal(chunks.reduce((sum, c) => sum + daily(c).items.length, 0), 1800)
  assert.equal(daily(chunks[0]).discovery_clicked, 1800)
  for (const chunk of chunks) {
    assert.equal(daily(chunk).schema, 2)
    assert.equal(daily(chunk).time_zone, Intl.DateTimeFormat().resolvedOptions().timeZone)
    assert.ok(Buffer.byteLength(JSON.stringify(chunk)) + 128 <= 512 * 1024)
    assert.doesNotMatch(JSON.stringify(chunk), /NEVER_SEND/)
  }
})
