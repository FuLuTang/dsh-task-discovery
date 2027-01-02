// Main-agent and channel tool bodies against an in-memory store.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createStore, createMemoryBackend } from '../host/store.js'
import { createConfigService, storeConfigBackend } from '../host/config.js'
import * as ops from '../host/ops.js'
import { ACTIONS, CLOSE_REASONS, TRIGGERS, URGENCIES } from '../host/core/events.js'
import { renderWakeNotice } from '../host/core/wake.js'
import { removeDelivered } from '../host/scheduler.js'
import { toolGroup, unknownToolNames, mainToolSpecs, MAIN_TOOL_NAMES } from '../host/tools-main.js'
import { sessionReadTools, parseTime } from '../host/tools-channel.js'

const NOW = Date.UTC(2026, 11, 4, 12)

/** td_channel_delete over an existing store, in a turn the user started. */
async function setupUserTurnDelete(store, calls) {
  const config = createConfigService({ backend: storeConfigBackend(store) })
  const spec = mainToolSpecs({ store, config, now: () => NOW, tz: 0, turnSource: () => 'user', isUserTurn: () => true, channelDirs: (id) => ({ scripts: `/ws/channels/${id}/scripts`, state: `/ws/channels/${id}/state` }), deleteChannel: async (id, opts) => { calls.deleted.push([id, opts.mergeInto ?? null, opts.actor]); return { ok: true, archived: true, filesRemoved: true, moved: 0 } } }).find((x) => x.name === 'td_channel_delete')
  return (args) => spec.execute(args, {})
}

async function setup({ source = 'report', conversation = null, askChannel = null, listTools = undefined } = {}) {
  const store = createStore({ backend: createMemoryBackend({ config: { listCap: 2 } }), now: () => NOW })
  await store.load()
  await ops.ensureBuiltinChannelsOp(store)
  await ops.syncWorkspacesOp(store, { workspaces: [{ id: 'w1' }] })
  await ops.updateWorkspaceOp(store, { id: 'w1', patch: { type: 'dedicated' } })
  const config = createConfigService({ backend: storeConfigBackend(store) })
  let n = 0
  const calls = { ensured: [], ran: [], agents: [], asked: [], deleted: [], moved: [], trial: [] }
  const specs = mainToolSpecs({
    store, config, now: () => NOW, tz: 0, newId: (p) => `${p}_${++n}`,
    turnSource: () => source,
    isUserTurn: () => source === 'user',
    channelDirs: (id) => ({ scripts: `/ws/channels/${id}/scripts`, state: `/ws/channels/${id}/state` }),
    ensureChannelDirs: async (id) => { calls.ensured.push(id) },
    runChannelScripts: async (id) => { calls.ran.push(id); return [{ scriptId: 's', ok: true, stdout: 'x' }] },
    ensureChannelSession: async (id) => {
      calls.agents.push(id)
      await ops.patchChannelRuntimeOp(store, { id, patch: { sessionId: `s_${id}`, sessionTitle: '渠道 · GitHub' } })
      return `s_${id}`
    },
    channelSessionState: (id) => (store.getChannel(id)?.sessionId ? 'ok' : 'none'),
    listTools: listTools === undefined ? () => [{ name: 'read', description: 'Read a file.' }, { name: 'web_fetch', description: 'Fetch a URL.' }, { name: 'mcp__github__list_issues', description: 'List issues.' }, { name: 'mcp__github__get_pr', description: 'Get a PR.' }, { name: 'email_list', description: 'List mail.' }, { name: 'td_event_create', description: 'x' }] : listTools,
    trialWake: (id) => { calls.trial.push(id); return id === 'conversation' ? { woken: false, reason: 'budget' } : id === 'ch_busy' ? { woken: false, reason: 'concurrency' } : { woken: true, reason: 'pending' } },
    askChannel: askChannel ?? (async (id, q) => { calls.asked.push([id, q]); return { ok: true, answer: 'forty-two', calls: 1 } }),
    deleteChannel: async (id, opts) => { calls.deleted.push([id, opts.mergeInto ?? null, opts.actor]); return { ok: true, archived: true, filesRemoved: true, moved: 0 } },
    moveScripts: async (args) => { calls.moved.push(args); return { ok: true, scripts: args.scriptIds, copied: ['scripts/a.js'], failed: [] } },
    listWorkspaces: () => [{ id: 'w1', path: '/p', title: 'P' }, { id: 'w2', path: '/q', title: 'Q' }],
    conversation: () => conversation,
  })
  const tool = (name) => {
    const s = specs.find((x) => x.name === name)
    assert.ok(s, name)
    return async (args) => s.execute(args, {})
  }
  return { store, config, tool, calls, specs }
}

test('创建要求三个分类，更新可选，同锚点和普通更新保留首次产生环节', async () => {
  const { specs, tool, store } = await setup({ source: 'schedule' })
  for (const name of ['td_event_create', 'td_event_update']) {
    const params = specs.find(s => s.name === name).parameters
    for (const [k, choices] of Object.entries({ trigger: TRIGGERS, action: ACTIONS, urgency: URGENCIES })) {
      assert.deepEqual(params[k].enum, choices)
      if (name === 'td_event_create') assert.equal(params[k].required, true)
      else assert.equal(Object.hasOwn(params[k], 'required'), false)
      for (const choice of choices) assert.ok(params[k].description.includes(`${choice}:`))
    }
  }
  const input = { scope: 'global', title: 'A', detail: 'D', channelId: 'conversation', anchorId: 'a', trigger: 'incoming', action: 'reply', urgency: 'within_48h' }
  const create = tool('td_event_create')
  const update = tool('td_event_update')
  const { event: { id } } = JSON.parse(await create(input))
  for (const key of ['trigger', 'action', 'urgency']) {
    assert.equal(store.getEvent(id)[key], input[key])
    await assert.rejects(create({ ...input, [key]: 'unknown' }), /must be one of/)
    await assert.rejects(update({ id, [key]: null }), /must be one of/)
  }
  await update({ id, action: 'submit' })
  await ops.createEventOp(store, { input: { anchor: { externalId: 'a' }, trigger: 'deadline' }, scope: 'global', config: { listCap: 2 }, turnSource: 'user' })
  const { trigger, action, urgency, origin } = store.getEvent(id)
  assert.deepEqual({ trigger, action, urgency, origin }, { trigger: 'deadline', action: 'submit', urgency: 'within_48h', origin: 'schedule' })
})

test('点踩解释：仅点踩可补；未投递合并，投递中不丢，投递后只补一次', async () => {
  const { tool, store } = await setup()
  const create = async () => JSON.parse(await tool('td_event_create')({ scope: 'w1', title: 'A', detail: 'D', channelId: 'conversation' })).event.id
  const notice = () => renderWakeNotice({ feedback: store.getState().feedbackQueue, dropped: {}, workspaceLists: {}, now: NOW })
  const reason = (id, value = 'done') => ops.reasonOp(store, { id, reason: value })
  const invalid = { ok: false, code: 'invalid-input' }
  assert.deepEqual(await reason('missing'), { ok: false, code: 'not-found' })
  const plain = await create()
  assert.deepEqual(await reason(plain), invalid)
  await ops.transitionEventOp(store, { id: plain, to: 'skipped' })
  assert.deepEqual(await reason(plain), invalid)
  for (const late of [false, true]) {
    const id = await create()
    await ops.transitionEventOp(store, { id, to: 'skipped', reason: 'not-interested', workspaceId: 'w2' })
    const before = store.getState().feedbackQueue
    if (late) await store.transact(tx => { tx.state.feedbackQueue = [] })
    assert.deepEqual(await reason(id, 'unsupported'), invalid)
    assert.deepEqual(await reason(id), { ok: true })
    assert.deepEqual(await reason(id), { ok: true })
    assert.deepEqual(await reason(id, 'timing'), invalid)
    assert.equal(store.getEvent(id).downReason, 'done')
    const remaining = removeDelivered(store.getState().feedbackQueue, before)
    assert.equal(remaining.length, 1)
    assert.equal(Boolean(remaining[0].reasonOnly), late)
    assert.match(notice(), /reason=done .*list=w1 sessionWorkspace=w2/)
    assert.match(notice(), /the user has specified what was wrong/)
    if (late) assert.match(notice(), /reason for earlier not-interested/)
  }
})

test('tool list matches the declared names and every name has the td_ prefix', async () => {
  const { specs } = await setup()
  assert.deepEqual(specs.map((s) => s.name), [...MAIN_TOOL_NAMES])
  for (const s of specs) {
    assert.match(s.name, /^td_[a-z_]+$/)
    assert.ok(s.description.length > 10)
  }
})

test('缺口工具：追加到原记录，列表保留拒绝和作废状态，不返回证据或规则', async () => {
  const { store, tool, specs } = await setup()
  const note = tool('td_gap_note')
  const input = { what: '资料库', sessionId: 's_a', note: '工具读取失败' }
  const { id } = JSON.parse(await note(input))
  await note({ ...input, gapId: id, sessionId: 's_b' })
  assert.deepEqual(store.getGap(id).sightings.map(x => x.sessionId), ['s_a', 's_b'])
  await store.transact(tx => tx.putGap({ id: 'old', what: '旧来源', status: 'declined', statusAt: NOW, sightings: [] }))
  assert.match(specs.find(s => s.name === 'td_gap_note').description, /single entry in td_gap_list.*Only open gaps take new notes.*declined or dropped need does not get a new entry/)
  await tool('td_gap_set')({ gapId: id, status: 'dropped', reason: '用户已确认不再需要' })
  const { gaps } = JSON.parse(await tool('td_gap_list')({}))
  assert.deepEqual(gaps.find(x => x.id === id), { id, what: input.what, status: 'dropped', reason: '用户已确认不再需要' })
  assert.equal(gaps.find(x => x.id === 'old').status, 'declined')
  await assert.rejects(note({ ...input, gapId: 'old' }), /not-open/)
  for (const spec of specs.filter(s => s.name.startsWith('td_gap_'))) assert.doesNotMatch(JSON.stringify(spec), /\d/)
})

test('缺口工具：建议卡与关闭互斥，关闭必须说明原因，不能代用户表态', async () => {
  const { store, tool } = await setup()
  const set = tool('td_gap_set')
  const gapId = 'ready'
  const sightings = [9, 5, 0].map(days => ({ at: NOW - days * 86400000, sessionId: `s_${days}`, note: '读取失败' }))
  await store.transact(tx => tx.putGap({ id: gapId, what: '资料库', status: 'open', statusAt: NOW, sightings }))
  const offer = { title: '连接资料库', detail: '读取公开目录', prompt: '请帮我连接资料库' }
  for (const invalid of [{}, { offer, reason: '冲突' }, { offer, status: 'resolved' }, { status: 'resolved' }, { status: 'declined', reason: '代用户拒绝' }]) {
    await assert.rejects(set({ gapId, ...invalid }), /either offer or status/)
  }
  await set({ gapId, offer })
  assert.deepEqual(store.getGap(gapId).offer, offer)
  await set({ gapId, status: 'resolved', reason: '现有工具已能读取' })
  assert.equal(store.getGap(gapId).status, 'resolved')
})

test('event create: create, same anchor updates, tombstones reported, list full', async () => {
  const { store, tool } = await setup()
  const create = tool('td_event_create')
  const r1 = JSON.parse(await create({ scope: 'global', title: 'Review PR 12', prompt: 'Review PR 12 (verified today)', channelId: 'conversation', anchorId: 'gh:12', anchorUrl: 'https://github.com/x/y/pull/12' }))
  assert.equal(r1.created, true)
  assert.deepEqual(r1.relatedTombstones, [])
  const r2 = JSON.parse(await create({ scope: 'global', title: 'Review PR 12 again', prompt: 'p2', channelId: 'conversation', anchorId: 'gh:12' }))
  assert.equal(r2.updated, true)
  assert.equal(r2.event.id, r1.event.id)
  assert.equal(r2.event.url, 'https://github.com/x/y/pull/12', 'omitted url kept')
  const log = store.listLog({ limit: 5 }).items
  assert.equal(log[0].actor, 'main-agent')
  assert.equal(log[0].turnSource, 'report')
  // tombstone with the same anchor
  await ops.transitionEventOp(store, { id: r1.event.id, to: 'skipped' })
  const r3 = JSON.parse(await create({ scope: 'global', title: 'PR 12', prompt: 'p3', channelId: 'conversation', anchorId: 'gh:12' }))
  assert.equal(r3.created, true)
  assert.equal(r3.relatedTombstones.length, 1)
  assert.equal(r3.relatedTombstones[0].status, 'skipped')
  await create({ scope: 'global', title: 'Other', prompt: 'p', channelId: 'conversation' })
  await assert.rejects(create({ scope: 'global', title: 'Third', prompt: 'p', channelId: 'conversation' }), /list-full/)
  await assert.rejects(create({ scope: 'global', title: 'x', prompt: 'p', channelId: 'c', anchorUrl: 'https://a' }), /needs anchorId/)
  await assert.rejects(create({ scope: 'global', title: 'x', prompt: 'p', channelId: 'c', anchorId: 'a', anchorUrl: 'javascript:alert(1)' }), /http/)
})

test('only global and classified dedicated lists are valid tool destinations', async () => {
  const { store, tool, specs } = await setup()
  const input = { title: 'Resume', prompt: 'Continue', channelId: 'conversation' }
  const { id } = JSON.parse(await tool('td_event_create')({ ...input, scope: 'w1' })).event
  for (const [type, classified] of [['general', true], ['dedicated', false], ['excluded', true]]) {
    await store.transact(tx => Object.assign(tx.state.lists.workspaces.w1, { type, classified }))
    const error = /does not display its own list.*global.*dedicated/
    await assert.rejects(tool('td_event_create')({ ...input, scope: 'w1', pushGlobal: true }), error)
    await assert.rejects(tool('td_event_update')({ id, scope: 'w1', title: 'bad' }), error)
    await assert.rejects(tool('td_list_set')({ scope: 'w1', eventIds: [id] }), error)
    assert.equal(store.getEvent(id).title, 'Resume')
  }
  await tool('td_event_update')({ id, scope: 'global' })
  assert.deepEqual(store.getState().lists.global, [id])
  assert.deepEqual(store.getState().lists.workspaces.w1.eventIds, [])
  const params = specs.find(s => s.name === 'td_event_create').parameters
  assert.match(params.scope.description, /Otherwise use "global".*general workspace/)
  assert.match(params.title.description, /even in the same workspace.*main or channel conversations/)
})

test('event update, close, search and lists', async () => {
  const { tool } = await setup()
  const ev = JSON.parse(await tool('td_event_create')({ scope: 'w1', title: 'A', prompt: 'pa', channelId: 'conversation' })).event
  const up = JSON.parse(await tool('td_event_update')({ id: ev.id, title: 'A2' }))
  assert.equal(up.event.title, 'A2')
  const list = JSON.parse(await tool('td_list_get')({ scope: 'w1' }))
  assert.equal(list.events[0].prompt, 'pa')
  assert.equal(list.cap, 2)
  await assert.rejects(tool('td_list_get')({ scope: 'nope' }), /unknown scope/)
  assert.equal(await tool('td_list_set')({ scope: 'global', eventIds: [ev.id] }), 'ok')
  const closed = JSON.parse(await tool('td_event_close')({ items: [{ id: ev.id, reason: 'done' }, { id: 'ev_missing', reason: 'mistaken' }] }))
  assert.equal(closed[ev.id], 'closed')
  assert.equal(closed.ev_missing, 'not-found')
  const s = JSON.parse(await tool('td_event_search')({ query: 'a2', status: 'tombstone' }))
  assert.equal(s.total, 0)
  assert.equal(JSON.parse(await tool('td_event_search')({ status: 'active' })).total, 0)
})

test('td_event_close validates the whole batch and keeps each event’s own reason', async () => {
  const { specs, tool, store } = await setup()
  const { items } = specs.find((s) => s.name === 'td_event_close').parameters
  const { id, reason } = items.items.properties
  assert.ok(items.required && id.required && reason.required)
  assert.deepEqual(reason.enum, CLOSE_REASONS)
  assert.deepEqual(CLOSE_REASONS, ['time_passed', 'done', 'replaced', 'mistaken'])
  for (const code of CLOSE_REASONS) assert.ok(reason.description.includes(`${code}:`))
  const close = tool('td_event_close')
  const create = async (title) => JSON.parse(await tool('td_event_create')({ scope: 'global', title, prompt: 'p', channelId: 'conversation' })).event.id
  const first = await create('A'), second = await create('B')
  const entry = { id: first, reason: 'time_passed' }
  await assert.rejects(close({ ids: [first] }), /items/)
  await assert.rejects(close({ items: [{ reason: 'done' }] }), /id/)
  await assert.rejects(close({ items: [entry, { id: second }] }), /reason/)
  await assert.rejects(close({ items: [entry, { id: second, reason: 'other' }] }), /reason/)
  assert.equal(store.getEvent(first).status, 'active')
  await store.transact(tx => {
    for (const id of [first, second]) tx.putEvent({ ...tx.getEvent(id), linkOpenedAt: tx.now })
  })
  await close({ items: [entry, { id: second, reason: 'replaced' }] })
  assert.equal(JSON.parse(await tool('td_event_search')({ ids: [first] })).events[0].outcome, 'link_opened')
  assert.equal(store.getEvent(first).closeReason, 'time_passed')
  assert.equal(store.getEvent(second).closeReason, 'replaced')
})

test('channel upsert creates dirs, updates, deletes; run scripts and ask delegate', async () => {
  const { tool, calls, store } = await setup()
  const c = JSON.parse(await tool('td_channel_upsert')({ name: 'GitHub', icon: 'github', tools: ['read'], shell: false }))
  assert.equal(c.created, true)
  const id = c.channel.id
  assert.deepEqual(calls.agents, [id], 'creating a channel creates its conversation at once')
  assert.deepEqual(c.channel.conversation, { state: 'ok', sessionId: `s_${id}`, title: '渠道 · GitHub' })
  assert.equal(c.channel.enabled, true, 'new channels are enabled')
  assert.equal(c.channel.scriptsDir, `/ws/channels/${id}/scripts`)
  assert.deepEqual(calls.ensured, [id])
  const u = JSON.parse(await tool('td_channel_upsert')({ id, scripts: [{ argv: ['node', 'scripts/gh.js'] }], tools: null }))
  assert.equal(u.channel.scripts[0].mode, 'json')
  assert.equal(u.channel.tools, null)
  await assert.rejects(tool('td_channel_upsert')({ id, writablePaths: ['relative'] }), /writablePaths/)
  await assert.rejects(tool('td_channel_upsert')({}), /name/)
  JSON.parse(await tool('td_channel_upsert')({ id, enabled: false }))
  assert.equal(store.getChannel(id).enabled, false)
  assert.equal(store.getChannel(id).enabledBy, 'agent', 'a switch by the main agent is recorded as its own')
  await assert.rejects(tool('td_channel_ask')({ id, question: 'q' }), /disabled/)
  const listed = (await tool('td_channel_list')({})).split('\n')
  assert.match(listed.find(line => line.startsWith(`${id} `)), new RegExp(`^${id} "GitHub" disabled \\(by agent\\) conversation=ok`), 'disabled channels are listed')
  await tool('td_channel_upsert')({ id, enabled: true })
  assert.deepEqual(calls.agents, [id], 'changing a channel does not create another conversation')
  assert.match(await tool('td_channel_ask')({ id, question: 'how many?' }), /forty-two/)
  assert.deepEqual(calls.asked, [[id, 'how many?']])
  assert.match(await tool('td_channel_run_scripts')({ id }), /"ok":true/)
  assert.deepEqual(calls.ran, [id])
  const lines = (await tool('td_channel_list')({})).split('\n')
  assert.equal(lines.length, 3)
  assert.match(lines.find(line => line.startsWith(`${id} `)), new RegExp(`^${id} "GitHub" enabled \\(by agent\\) conversation=ok "渠道 · GitHub" scripts=`))
  const full = JSON.parse(await tool('td_channel_list')({ id }))
  assert.equal(full.scriptsDir, `/ws/channels/${id}/scripts`)
  assert.equal(full.enabledBy, 'agent')
  const moved = JSON.parse(await tool('td_channel_scripts_move')({ from: id, to: 'ch_x', scriptIds: ['sc_1'] }))
  assert.deepEqual(moved, { moved: ['sc_1'], filesCopied: ['scripts/a.js'] })
  await assert.rejects(tool('td_channel_delete')({ id }), /deleted only at the user's request, and this turn was not started by the user\. Nothing was deleted/)
  assert.deepEqual(calls.deleted, [], 'refused before deleting')
  const userDelete = await setupUserTurnDelete(store, calls)
  assert.deepEqual(JSON.parse(await userDelete({ id, mergeInto: 'conversation' })), { deleted: true, archived: true, filesRemoved: true, eventsMoved: 0 })
  assert.deepEqual(calls.deleted, [[id, 'conversation', 'main-agent']])
})

test('workspaces, notes, config', async () => {
  const { tool, store, config, specs } = await setup({ conversation: { workspaceActivity: async () => ({ w1: NOW }) } })
  const ws = JSON.parse(await tool('td_workspace_list')({}))
  assert.equal(ws[0].lastUserMessage, '2026-12-04 12:00')
  assert.equal(ws[1].type, 'general')
  const set = JSON.parse(await tool('td_workspace_set')({ id: 'w2', type: 'dedicated', description: 'repo Q' }))
  assert.equal(set.type, 'dedicated')
  assert.equal(set.setBy, 'agent')
  await ops.updateWorkspaceOp(store, { actor: 'ui', id: 'w2', patch: { description: '手动' } })
  await assert.rejects(tool('td_workspace_set')({ id: 'w2', type: 'general' }), /Only the user/)
  await assert.rejects(tool('td_workspace_set')({ id: 'w9', type: 'dedicated' }), /unknown-workspace/)
  assert.match(await tool('td_notes_write')({ text: 'prefers short titles' }), /saved/)
  assert.equal(store.getState().notes, 'prefers short titles')
  const cfg = JSON.parse(await tool('td_config')({}))
  assert.equal(cfg.listCap, 2)
  assert.equal(cfg.intensity, 'balanced')
  const configSpec = specs.find((x) => x.name === 'td_config')
  assert.match(configSpec.description, /investigationsPerDay/)
  assert.doesNotMatch(configSpec.parameters.patch.description, /e\.g\.|budgetUnits.*200/)
  await assert.rejects(tool('td_config')({ patch: { budgetUnits: 50 } }), /only in a turn the user started/)
  const ch = JSON.parse(await tool('td_config')({ patch: { maxItems: 2 } }))
  assert.deepEqual(ch.changed, ['maxItems'])
  const entry = store.listLog({ limit: 1 }).items[0]
  assert.equal(entry.target, 'config')
  assert.equal(entry.actor, 'main-agent')
})

test('user-turn tool calls are logged with turnSource user; user-only config keys allowed there', async () => {
  const { tool, store } = await setup({ source: 'user' })
  await tool('td_event_create')({ scope: 'global', title: 'U', prompt: 'p', channelId: 'conversation' })
  assert.equal(store.listLog({ limit: 1 }).items[0].turnSource, 'user')
  const ch = JSON.parse(await tool('td_config')({ patch: { budgetUnits: 50 } }))
  assert.deepEqual(ch.changed, ['budgetUnits'])
  await assert.rejects(tool('td_config')({ patch: { budgetUnits: -1 } }), /budgetUnits/)
})

test('session tools', async () => {
  const seen = []
  const [changed, tail] = sessionReadTools({
    conversation: () => ({ changedSessions: async (s) => { seen.push(s); return [{ id: 's1', updatedAt: NOW }] }, sessionTail: async (id, n) => (id === 's1' ? { ok: true, id, n, messages: [] } : { ok: false, message: `Unknown session ${id} (not found)` }) }),
    now: () => NOW,
  })
  assert.match(await changed.execute({}), /s1/)
  assert.equal(seen[0], NOW - 24 * 3600_000)
  await changed.execute({ since: '2026-12-01T00:00:00Z' })
  assert.equal(seen[1], Date.UTC(2026, 11, 1))
  assert.match(await tail.execute({ sessionId: 's1', turns: 99 }), /"n":20/)
  await assert.rejects(async () => tail.execute({ sessionId: 'nope' }), /not found/)
  assert.throws(() => parseTime('garbage', 0), /ISO 8601/)
  const [noSrc] = sessionReadTools({ conversation: () => null, now: () => NOW })
  await assert.rejects(async () => noSrc.execute({}), /not available/)
})

test('ops: usage and runtime fields are silent bookkeeping', async () => {
  const { store } = await setup()
  const rev = store.getState().rev
  await ops.recordUsageOp(store, { delta: { calls: 2, inputTokens: 5 }, tz: 0 })
  await ops.patchStateRuntimeOp(store, { mainSessionId: 's' })
  await ops.patchChannelRuntimeOp(store, { id: 'conversation', patch: { sessionId: 'x' } })
  assert.equal(store.getState().rev, rev)
  assert.equal(store.getState().usage['2026-12-04'].calls, 2)
  assert.equal(store.getChannel('conversation').sessionId, 'x')
})

test('notes writes are logged with the turn source; queues can be cleared', async () => {
  const { store } = await setup()
  assert.equal(await ops.writeNotesOp(store, { text: 'n1', actor: 'main-agent', turnSource: 'feedback' }), true)
  assert.equal(await ops.writeNotesOp(store, { text: 'n1', actor: 'main-agent', turnSource: 'feedback' }), false, 'unchanged text is not logged again')
  const e = store.listLog({ limit: 1 }).items[0]
  assert.equal(e.target, 'notes')
  assert.equal(e.turnSource, 'feedback')
  await store.transact((tx) => { tx.state.feedbackQueue.push({ kind: 'clicked', eventId: 'e', title: 't', scope: 'global', workspaceId: null, at: NOW }) })
  const n = store.getState().feedbackQueue.length
  assert.deepEqual(await ops.clearQueuesOp(store, { feedback: true }), { feedback: n, relays: 0 })
  assert.equal(store.getState().feedbackQueue.length, 0)
})

test('channel switches record who made them; delete with mergeInto moves active events; scripts move with progress and pending', async () => {
  const { store } = await setup()
  const a = (await ops.createChannelOp(store, { body: { name: 'A', scripts: [{ argv: ['node', 'scripts/a.js'] }, { argv: ['b'] }] } })).channel
  const b = (await ops.createChannelOp(store, { body: { name: 'B' } })).channel
  await ops.updateChannelOp(store, { id: a.id, body: { enabled: false }, actor: 'ui' })
  assert.equal(store.getChannel(a.id).enabledBy, 'user')
  await ops.updateChannelOp(store, { id: a.id, body: { instructions: 'x' }, actor: 'main-agent' })
  assert.equal(store.getChannel(a.id).enabledBy, 'user', 'only switches are recorded')
  await ops.updateChannelOp(store, { id: a.id, body: { enabled: true }, actor: 'main-agent' })
  assert.equal(store.getChannel(a.id).enabledBy, 'agent')
  const sid = store.getChannel(a.id).scripts[0].id
  await store.transact((tx) => {
    const c = tx.getChannel(a.id)
    tx.putChannel({ ...c, scripts: c.scripts.map((s, i) => (i === 0 ? { ...s, progress: { n: 3 } } : s)), pending: [{ scriptId: sid, at: 1, externalId: 'x', url: null, time: null, text: 't' }] })
  })
  const mv = await ops.moveScriptsOp(store, { from: a.id, to: b.id, scriptIds: [sid], rewriteArgv: (argv) => argv.map((x) => x.replace('a.js', 'a2.js')) })
  assert.equal(mv.ok, true)
  assert.deepEqual(store.getChannel(b.id).scripts.map((s) => [s.id, s.argv, s.progress]), [[sid, ['node', 'scripts/a2.js'], { n: 3 }]])
  assert.equal(store.getChannel(b.id).pending.length, 1)
  assert.equal(store.getChannel(a.id).scripts.length, 1)
  assert.equal((await ops.moveScriptsOp(store, { from: a.id, to: b.id, scriptIds: ['nope'] })).ok, false)
  const ev = await ops.createEventOp(store, { input: { title: 'E', prompt: 'p', channelId: a.id, anchor: { externalId: 'e1' } }, scope: 'global', config: { listCap: 6 } })
  assert.equal((await ops.deleteChannelOp(store, { id: a.id, mergeInto: a.id })).ok, false)
  const del = await ops.deleteChannelOp(store, { id: a.id, mergeInto: b.id, actor: 'ui' })
  assert.equal(del.ok, true)
  assert.equal(del.moved, 1)
  assert.equal(store.getEvent(ev.event.id).channelId, b.id)
  assert.equal(store.getChannel(a.id).deleted, true)
  assert.equal(store.getChannel(a.id).scripts.length, 0)
  assert.equal((await ops.deleteChannelOp(store, { id: 'conversation' })).code, 'builtin-channel')
})

test('relay queue keeps the newest and counts drops', async () => {
  const { store } = await setup()
  for (let i = 0; i < ops.RELAY_QUEUE_MAX + 2; i++) await ops.queueRelayOp(store, { id: `r${i}`, channelId: 'c', name: 'C', at: i, text: 't', error: null, origin: 'plugin' })
  const st = store.getState()
  assert.equal(st.pendingRelays.length, ops.RELAY_QUEUE_MAX)
  assert.equal(st.pendingRelays[0].id, 'r2')
  assert.equal(st.pendingRelaysDropped, 2)
  await ops.takeRelaysOp(store, { ids: ['r2', 'r3'], droppedTold: 2 })
  assert.equal(store.getState().pendingRelays.length, ops.RELAY_QUEUE_MAX - 2)
  assert.equal(store.getState().pendingRelaysDropped, 0)
})

test('5: omitted list events and clipped prompts point to a call that returns them in full', async () => {
  const { tool } = await setup()
  const ev = JSON.parse(await tool('td_event_create')({ scope: 'global', title: 'Long', prompt: 'x'.repeat(3000), channelId: 'conversation' })).event
  const list = JSON.parse(await tool('td_list_get')({ scope: 'global' }))
  assert.equal(list.events[0].promptTruncated, true)
  assert.match(list.more, /td_event_search with their ids/)
  const full = JSON.parse(await tool('td_event_search')({ ids: [ev.id, 'ev_nope'] }))
  assert.equal(full.events[0].prompt.length, 3000)
  assert.deepEqual(full.notFound, ['ev_nope'])
})

test('5: td_sessions_changed pages to older sessions with `before`', async () => {
  const base = Date.UTC(2026, 11, 4)
  const sessions = Array.from({ length: 400 }, (_, i) => ({ sessionId: `s${i}`, title: 'x'.repeat(80), workspaceId: null, updatedAt: base + i * 1000, running: false }))
  const { tool } = await setup({ conversation: { changedSessions: async () => sessions } })
  const first = JSON.parse(await tool('td_sessions_changed')({ since: '2026-12-01T00:00:00Z' }))
  assert.ok(first.omitted > 0)
  const before = /before="([^"]+)"/.exec(first.more)[1]
  const second = JSON.parse(await tool('td_sessions_changed')({ since: '2026-12-01T00:00:00Z', before }))
  const ids1 = new Set(first.sessions.map((s) => s.sessionId))
  assert.ok(second.sessions.length > 0 && second.sessions.every((s) => !ids1.has(s.sessionId)), 'the next page holds the older sessions')
})

test('a channel created switched off records who did it', async () => {
  const { store } = await setup()
  const a = (await ops.createChannelOp(store, { body: { name: 'A', enabled: false }, actor: 'ui' })).channel
  const b = (await ops.createChannelOp(store, { body: { name: 'B', enabled: false }, actor: 'main-agent' })).channel
  const c = (await ops.createChannelOp(store, { body: { name: 'C' }, actor: 'ui' })).channel
  assert.deepEqual([a.enabledBy, b.enabledBy, c.enabledBy], ['user', 'agent', null])
})

test('td_channel_ask returns the text of a turn that failed after writing, with how it ended', async () => {
  const { tool, store } = await setup()
  const id = JSON.parse(await tool('td_channel_upsert')({ name: 'G' })).channel.id
  void store
  const t2 = await setup({ askChannel: async () => ({ ok: false, answer: 'partial', error: 'turn ended: max-tokens', calls: 1 }) })
  const id2 = JSON.parse(await t2.tool('td_channel_upsert')({ name: 'G' })).channel.id
  assert.match(await t2.tool('td_channel_ask')({ id: id2, question: 'q' }), /partial[\s\S]*did not complete: turn ended: max-tokens/)
  const t3 = await setup({ askChannel: async () => ({ ok: false, answer: '', error: 'boom', calls: 0 }) })
  const id3 = JSON.parse(await t3.tool('td_channel_upsert')({ name: 'G' })).channel.id
  await assert.rejects(t3.tool('td_channel_ask')({ id: id3, question: 'q' }), /boom/)
  void id
})

test('td_tools_list groups the tools a channel can be given, filters, hides td_ tools; upsert names unknown tools; id is the parameter name', async () => {
  const { tool } = await setup()
  const all = await tool('td_tools_list')({})
  assert.match(all, /^5 tools/)
  assert.match(all, /\[mcp:github\]\nmcp__github__get_pr: Get a PR\.\nmcp__github__list_issues: List issues\./)
  assert.match(all, /\[email\]\nemail_list: List mail\./)
  assert.doesNotMatch(all, /td_event_create/)
  assert.match(await tool('td_tools_list')({ query: 'issues' }), /^1 tools[\s\S]*list_issues/)
  assert.match(await tool('td_tools_list')({ group: 'email' }), /^1 tools/)
  const c = JSON.parse(await tool('td_channel_upsert')({ name: 'G', tools: ['read', 'mcp__github__list_isues'] }))
  assert.deepEqual(c.unknownTools, ['mcp__github__list_isues'])
  const ok = JSON.parse(await tool('td_channel_upsert')({ id: c.channel.id, tools: ['read'] }))
  assert.equal(ok.unknownTools, undefined)
  assert.match(await tool('td_channel_ask')({ id: c.channel.id, question: 'q' }), /forty-two/)
  const off = JSON.parse(await tool('td_channel_upsert')({ name: 'Off', enabled: false }))
  assert.equal(off.channel.conversation.state, 'none', 'a channel created switched off gets no conversation')
  const none = await setup({ listTools: () => null })
  await assert.rejects(none.tool('td_tools_list')({}), /not available/)
})

test('tool groups', () => {
  assert.equal(toolGroup('mcp__redfox__ai_search_baidu'), 'mcp:redfox')
  assert.equal(toolGroup('email_list'), 'email')
  assert.equal(toolGroup('read'), 'read')
  assert.deepEqual(unknownToolNames(['a', 'b'], [{ name: 'a' }]), ['b'])
  assert.deepEqual(unknownToolNames(null, [{ name: 'a' }]), [])
})

test('td_channel_run_scripts with wake wakes the channel right after and says so, or why not', async () => {
  const { tool, calls } = await setup()
  const id = JSON.parse(await tool('td_channel_upsert')({ name: 'G' })).channel.id
  const r = JSON.parse(await tool('td_channel_run_scripts')({ id, wake: true }))
  assert.deepEqual(r.wake, { woken: true, reason: 'pending', note: 'its result arrives as a channel report' })
  const n = JSON.parse(await tool('td_channel_run_scripts')({ id: 'conversation', wake: true }))
  assert.deepEqual(n.wake, { woken: false, reason: 'budget', why: "today's weighted token budget is used up" })
  const plain = JSON.parse(await tool('td_channel_run_scripts')({ id }))
  assert.equal(plain.wake, undefined)
  assert.deepEqual(calls.trial, [id, 'conversation'])
})

test('td_channel_run_scripts says that a channel not woken for concurrency is woken at the next round and that reports need no waiting', async () => {
  const t = await setup()
  const id = JSON.parse(await t.tool('td_channel_upsert')({ name: 'G' })).channel.id
  const spec = t.specs ? t.specs.find((x) => x.name === 'td_channel_run_scripts') : null
  void spec
  const desc = mainToolSpecs({ store: t.store, config: { get: () => ({}) }, now: () => 0, tz: 0, turnSource: () => 'user', channelDirs: () => ({ scripts: '', state: '' }), ensureChannelDirs: async () => {}, runChannelScripts: async () => [], listWorkspaces: () => [], conversation: () => null }).find((x) => x.name === 'td_channel_run_scripts').description
  assert.match(desc, /inserted into your current turn at its next step, so there is no need to wait for it \(no sleep\)/)
  assert.match(desc, /woken at the next script round/)
  void id
})

test('the concurrency answer says the channel waits for the next round and no sleep is needed', async () => {
  const { tool, store } = await setup()
  await store.transact((tx) => { const c = tx.getChannel('conversation'); tx.putChannel({ ...c, id: 'ch_busy', builtin: null }) })
  const r = JSON.parse(await tool('td_channel_run_scripts')({ id: 'ch_busy', wake: true }))
  assert.equal(r.wake.reason, 'concurrency')
  assert.match(r.wake.why, /woken at the next script round/)
  assert.match(r.wake.why, /no need to wait \(no sleep\)/)
})

test('command allowlist tools: list with sources, add narrow rules with a reason; upsert refuses scripts that start commands off the list', async () => {
  const { tool, store } = await setup()
  await ops.ensureBuiltinCliRulesOp(store)
  assert.match(await tool('td_cli_list')({ query: 'bili' }), /b-bili-notifications \[builtin\] \/bili\(\?: --pretty\| --compact\| --raw\)\* feed notifications/)
  const added = JSON.parse(await tool('td_cli_allow')({ pattern: 'bili feed replies --peek( --limit \\d+)?', reason: 'the peek option leaves unread counts alone' }))
  assert.equal(added.added, true)
  assert.equal(added.rule.source, 'agent')
  await assert.rejects(tool('td_cli_allow')({ pattern: '.*', reason: 'x' }), /too broad/)
  await assert.rejects(tool('td_channel_upsert')({ name: 'B', scripts: [{ argv: ['bili', 'feed', 'replies'] }] }), /scripts refused: "bili feed replies" \(not on the command allowlist\)/)
  const ok = JSON.parse(await tool('td_channel_upsert')({ name: 'B', scripts: [{ argv: ['bili', 'feed', 'notifications'] }] }))
  assert.equal(ok.created, true)
  const interp = JSON.parse(await tool('td_channel_upsert')({ id: ok.channel.id, scripts: [{ argv: ['node', 'scripts/x.mjs'] }] }))
  assert.equal(interp.updated, true, 'a node script is left to the runtime guard')
  assert.equal(interp.scriptWarnings, undefined)
})

test('创建建议必填内容图标，更新仍可清除，渠道图标只表示来源', async () => {
  const { specs } = await setup()
  const icon = name => specs.find(s => s.name === name).parameters.icon
  const create = icon('td_event_create')
  const update = icon('td_event_update')
  assert.equal(create.required, true)
  assert.doesNotMatch(create.description, /omit|optional|use the channel icon/i)
  for (const field of [create, update]) assert.match(field.description, /what the suggestion is about.*source channel is shown separately/)
  assert.ok(!update.required)
  assert.ok(update.oneOf.some(option => option.type === 'null'))
  assert.match(icon('td_channel_upsert').description, /^Icon for the source channel\./)
})

test('icon descriptions list the brand slugs read at start and say emoji and icon names show in colour', async () => {
  const { brandSlugs } = await import('../host/icon-assets.js')
  const { specs } = await setup()
  const desc = (name) => JSON.stringify(specs.find((s) => s.name === name).parameters.icon)
  const slugs = brandSlugs()
  assert.ok(slugs.length > 0)
  for (const name of ['td_event_create', 'td_channel_upsert']) {
    assert.match(desc(name), /brand:<slug>/)
    assert.ok(desc(name).includes(slugs.join(', ')), name)
    assert.match(desc(name), /Emoji and common icon names are shown as colour icons/)
  }
  assert.match(desc('td_event_update'), /brand:<slug>/)
})

test('td_channel_upsert refuses scripts run by an interpreter other than node or Python', async () => {
  const { tool, store } = await setup()
  await ops.ensureBuiltinCliRulesOp(store)
  await assert.rejects(tool('td_channel_upsert')({ name: 'S', scripts: [{ argv: ['bash', 'scripts/x.sh'] }] }), /"bash" scripts are not allowed[\s\S]*rewrite it in node or Python/)
  const ok = JSON.parse(await tool('td_channel_upsert')({ name: 'P', scripts: [{ argv: ['python3', 'scripts/x.py'] }] }))
  assert.equal(ok.created, true)
})

test('icon descriptions name the brands loaded online; the list equals the client map', async () => {
  const { REMOTE_BRAND_NAMES } = await import('../host/tools-main.js')
  const { REMOTE_BRANDS } = await import('../client/src/ui/remote-brands.js')
  assert.deepEqual([...REMOTE_BRAND_NAMES], Object.keys(REMOTE_BRANDS))
  const { specs } = await setup()
  for (const name of ['td_event_create', 'td_channel_upsert']) {
    const d = JSON.stringify(specs.find((s) => s.name === name).parameters.icon)
    assert.match(d, /brand:outlook, brand:outlook-calendar, brand:onenote, brand:teams/)
    assert.match(d, /brand:wecom, brand:dingtalk, brand:feishu, brand:lark are loaded online in the browser, showing a letter tile when they cannot be loaded/)
  }
  assert.match(JSON.stringify(specs.find((s) => s.name === 'td_event_update').parameters.icon), /loaded online in the browser/)
})

test('the list-order description does not reward source access by itself', async () => {
  const { specs } = await setup()
  const d = specs.find((s) => /^Set the complete order of one list/.test(s.description ?? ''))
  assert.ok(d)
  assert.doesNotMatch(d.description, /rank a little higher/)
})

test('pushGlobal: set by td_event_create / td_event_update, shown by td_list_get and td_event_search, described', async () => {
  const { store, tool, specs } = await setup()
  const ev = JSON.parse(await tool('td_event_create')({ scope: 'w1', title: 'Deadline', prompt: 'p', channelId: 'conversation', pushGlobal: true })).event
  assert.equal(ev.pushGlobal, true)
  assert.equal(store.getEvent(ev.id).pushGlobal, true)
  const plain = JSON.parse(await tool('td_event_create')({ scope: 'w1', title: 'Plain', prompt: 'p', channelId: 'conversation' })).event
  assert.equal(store.getEvent(plain.id).pushGlobal, false)
  assert.ok(!('pushGlobal' in plain), 'only shown when set')
  assert.deepEqual(JSON.parse(await tool('td_list_get')({ scope: 'w1' })).events.map((e) => [e.title, e.pushGlobal]), [['Deadline', true], ['Plain', undefined]])
  assert.equal(JSON.parse(await tool('td_event_search')({ query: 'Deadline' })).events[0].pushGlobal, true)
  await tool('td_event_update')({ id: ev.id, pushGlobal: false })
  assert.equal(store.getEvent(ev.id).pushGlobal, false)
  await tool('td_event_update')({ id: plain.id, title: 'Plain 2' })
  assert.equal(store.getEvent(plain.id).pushGlobal, false, 'omitted keeps the value')
  await assert.rejects(tool('td_event_update')({ id: plain.id, pushGlobal: 'yes' }), /pushGlobal must be a boolean/)
  const g = JSON.parse(await tool('td_event_create')({ scope: 'global', title: 'G', prompt: 'p', channelId: 'conversation', pushGlobal: true })).event
  assert.equal(g.pushGlobal, true, 'accepted on a global item without complaint (ignored for display)')
  for (const name of ['td_event_create', 'td_event_update']) {
    const d = specs.find((s) => s.name === name).parameters.pushGlobal
    assert.equal(d.type, 'boolean')
    assert.match(d.description, /every other workspace \(except excluded ones\)/)
    assert.match(d.description, /new conversation in this item's workspace/)
    assert.match(d.description, /Do not overuse it/)
    assert.match(d.description, /a discovery worth seeing in every workspace can use it too/)
  }
})

test('pushGlobal on an anchored create: kept when omitted, changed when given', async () => {
  const { store, tool } = await setup()
  const a = JSON.parse(await tool('td_event_create')({ scope: 'w1', title: 'A', prompt: 'p', channelId: 'conversation', anchorId: 'x:1', pushGlobal: true })).event
  await tool('td_event_create')({ scope: 'w1', title: 'A again', prompt: 'p', channelId: 'conversation', anchorId: 'x:1' })
  assert.equal(store.getEvent(a.id).pushGlobal, true)
  await tool('td_event_create')({ scope: 'w1', title: 'A again', prompt: 'p', channelId: 'conversation', anchorId: 'x:1', pushGlobal: false })
  assert.equal(store.getEvent(a.id).pushGlobal, false)
})

test('discovery fields: kind through create and update; no channel needed; shown in the event view; no short title', async () => {
  const { store, tool, specs } = await setup()
  const r = JSON.parse(await tool('td_event_create')({ scope: 'global', title: 'Found it', detail: 'd', kind: 'discovery' }))
  assert.equal(r.created, true)
  assert.deepEqual([r.event.kind, r.event.channel], ['discovery', null])
  assert.equal(store.getEvent(r.event.id).channelId, null)
  const up = JSON.parse(await tool('td_event_update')({ id: r.event.id, title: 'Found it again' }))
  assert.equal(up.event.kind, 'discovery')
  const rem = JSON.parse(await tool('td_event_create')({ scope: 'global', title: 'Plain', prompt: 'p', channelId: 'conversation' })).event
  assert.ok(!('kind' in rem), 'a plain reminder does not show it')
  await assert.rejects(tool('td_event_create')({ scope: 'w1', title: 'No channel', prompt: 'p' }), /channelId must be a non-empty string/)
  for (const name of ['td_event_create', 'td_event_update']) {
    const p = specs.find((s) => s.name === name).parameters
    assert.deepEqual(p.kind.enum, ['reminder', 'discovery'])
    assert.ok(!('shortTitle' in p))
    assert.ok(!('actionLabel' in p), 'no button label')
  }
  const create = specs.find((s) => s.name === 'td_event_create')
  assert.ok(!create.parameters.channelId.required)
  // each field says who reads it; create and update share the same help
  assert.match(create.parameters.title.description, /Lead the title with the action/)
  assert.match(create.parameters.title.description, /what you found or what the user gains by acting/)
  assert.doesNotMatch(create.description, /<observation>|two or three short paragraphs|space between Chinese and Latin/)
  assert.doesNotMatch(create.parameters.detail.description, /你已经做了什么|接下来打算查什么/)
  const update = specs.find((s) => s.name === 'td_event_update')
  for (const f of ['title', 'prompt', 'detail']) assert.equal(update.parameters[f].description, create.parameters[f].description, f)
})

test('td_event_create leadId: the lead gets the new event id; a missing lead is reported beside the event', async () => {
  const { store, tool } = await setup()
  const lead = await ops.addLeadOp(store, { input: { question: 'Is the invoice date right?', from: { kind: 'main' } } })
  assert.ok(lead.ok, JSON.stringify(lead))
  const r = JSON.parse(await tool('td_event_create')({ scope: 'global', title: 'Invoice date wrong', detail: 'd', kind: 'discovery', leadId: lead.lead.id }))
  assert.deepEqual(r.leadLink, { leadId: lead.lead.id, linked: true })
  assert.equal(store.getLead(lead.lead.id).eventId, r.event.id)
  const miss = JSON.parse(await tool('td_event_create')({ scope: 'global', title: 'Other', detail: 'd', kind: 'discovery', leadId: 'ld_nope' }))
  assert.equal(miss.created, true)
  assert.equal(miss.leadLink.linked, false)
  assert.match(miss.leadLink.error, /not-found/)
  assert.equal(JSON.parse(await tool('td_event_create')({ scope: 'w1', title: 'Third', prompt: 'p', channelId: 'conversation' })).leadLink, undefined)
})

// ---------------------------------------------------------------------------
// leads (CONTRACT §23)

async function leadSetup({ user = false, config = {} } = {}) {
  const { leadTools } = await import('../host/tools-main.js')
  const clock = { t: NOW }
  const store = createStore({ backend: createMemoryBackend({ config }), now: () => clock.t })
  await store.load()
  const cfg = createConfigService({ backend: storeConfigBackend(store) })
  const specs = leadTools({ store, config: cfg, now: () => clock.t, tz: 0, turnSource: () => (user ? 'user' : 'report'), isUserTurn: () => user })
  const tool = (name) => async (args) => specs.find((x) => x.name === name).execute(args, {})
  return { store, tool, clock, specs }
}

test('leads: add with where and notBefore, list open by default (notYet), close with outcome and conclusion, closed ones searchable; full pool', async () => {
  const { store, tool, specs } = await leadSetup()
  assert.deepEqual(specs.map((x) => x.name), ['td_lead_add', 'td_lead_list', 'td_lead_close'])
  const a = JSON.parse(await tool('td_lead_add')({ question: 'Q1', why: 'W', where: 'shared folder /plans' }))
  assert.equal(a.added, true)
  assert.deepEqual(store.getLead(a.id).from, { kind: 'main' })
  const later = new Date(NOW + 3 * 86_400_000).toISOString().slice(0, 10)
  const b = JSON.parse(await tool('td_lead_add')({ question: 'Q2', notBefore: later }))
  await assert.rejects(tool('td_lead_add')({ question: 'Q3', notBefore: 'next week' }), /notBefore must be a date/)
  let list = JSON.parse(await tool('td_lead_list')({}))
  assert.deepEqual(list.leads.map((l) => l.id), [a.id, b.id])
  assert.deepEqual([list.leads[0].why, list.leads[0].where, list.leads[0].from, list.leads[0].notYet], ['W', 'shared folder /plans', 'main', undefined])
  assert.deepEqual([list.leads[1].notBefore, list.leads[1].notYet], [later, true])
  const closed = JSON.parse(await tool('td_lead_close')({ id: a.id, outcome: 'noted', conclusion: `the plan moved to March; ${'x'.repeat(1000)}` }))
  assert.deepEqual([closed.closed, closed.lead.outcome], [true, 'noted'])
  await assert.rejects(tool('td_lead_close')({ id: a.id, outcome: 'nothing', conclusion: 'c' }), /already closed/)
  await assert.rejects(tool('td_lead_close')({ id: 'ld_x', outcome: 'nothing', conclusion: 'c' }), /not found/)
  await assert.rejects(tool('td_lead_close')({ id: b.id, outcome: 'found', conclusion: 'c' }), /outcome must be one of told, noted, nothing, dropped/)
  await assert.rejects(tool('td_lead_close')({ id: b.id, outcome: 'nothing' }), /conclusion is required/)
  list = JSON.parse(await tool('td_lead_list')({ status: 'closed', query: 'march' }))
  assert.deepEqual(list.leads.map((l) => [l.id, l.outcome]), [[a.id, 'noted']])
  assert.ok(list.leads[0].conclusion.length < 400, 'conclusion shown as a preview')
  assert.deepEqual(JSON.parse(await tool('td_lead_list')({ status: 'closed', query: 'nothing like it' })).leads, [])
  for (let i = 0; i < 29; i++) await tool('td_lead_add')({ question: `q${i}` })
  const full = JSON.parse(await tool('td_lead_add')({ question: 'one more' }))
  assert.equal(full.added, false)
  assert.equal(full.openLeads.length, 30)
  assert.match(full.next, /td_lead_close/)
  // a lead's text has no fixed comparison types and no budget
  for (const x of specs) assert.doesNotMatch(JSON.stringify(x), /CV|portfolio|upstream|both sides|budget|investigat/i, x.name)
})

test('no tool description talks about the budget or investigations; td_notes_write has no project-materials template', async () => {
  const { specs } = await setup()
  for (const x of specs) assert.doesNotMatch(String(x.description).replace(/investigationsPerDay/g, ''), /today's budget|Costs model calls|investigat/i, x.name)
  assert.ok(!specs.some((x) => x.name === 'td_investigate'))
  const notes = specs.find((x) => x.name === 'td_notes_write')
  assert.doesNotMatch(notes.description, /Project materials|CV|upstream/)
  assert.match(notes.description, /"## Name" headings/)
  const upsert = specs.find((x) => x.name === 'td_channel_upsert')
  assert.match(upsert.description, /what the channel needs to know about the user to judge what matters to them in this source; update them when that changes/)
  assert.match(specs.find((x) => x.name === 'td_channel_ask').description, /Several channels can be asked at the same time/)
})
