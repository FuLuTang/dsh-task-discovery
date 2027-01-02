// Agent runtime (revision 4) against a fake DSH: channels are ordinary
// conversations in the plugin workspace. Turns follow the real log protocol:
// turn/start, admitted user/message events, assistant/message with the turn
// number, turn/end. Each channel turn is relayed to the main conversation
// (queued until the scheduler starts a main turn, except during configuration); unattended main turns are
// adopted in agent/pre-step.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStore, createMemoryBackend } from '../host/store.js'
import { createConfigService, storeConfigBackend } from '../host/config.js'
import * as ops from '../host/ops.js'
import { createAgentRuntime, mainBindingState, MAIN_ONLY_TOOL_RE } from '../host/agents.js'
import { buildMainWakeContext } from '../host/core/wake.js'

const MODEL = { provider: 'p', model: 'm' }

function fakeDsh() {
  /** @type {Record<string, Function[]>} */
  const listeners = {}
  const live = new Map()
  let seq = 0
  let msgN = 0
  let sessN = 0
  const turnN = new Map()
  const env = {
    followups: /** @type {any[]} */ ([]),
    steers: /** @type {any[]} */ ([]),
    injects: /** @type {any[]} */ ([]),
    cancels: /** @type {string[]} */ ([]),
    cancelOpts: /** @type {any[]} */ ([]),
    removed: /** @type {string[]} */ ([]),
    approval: new Map(),
    approvalWrites: /** @type {[string,string][]} */ ([]),
    selections: /** @type {[string, any][]} */ ([]),
    created: /** @type {any[]} */ ([]),
    titles: /** @type {[string,string][]} */ ([]),
    cwds: /** @type {[string,string][]} */ ([]),
    archived: /** @type {string[]} */ ([]),
    missing: new Set(),
    emitting: false,
    emit(session, type, data = {}) {
      env.emitting = true
      try {
        const event = { type, seq: ++seq, time: Date.now(), data }
        session.log?.push(event)
        for (const fn of listeners['session/event'] ?? []) fn(session, event)
      } finally {
        env.emitting = false
      }
    },
    createdEvent(agent) {
      for (const fn of listeners['agent/created'] ?? []) fn({ agent })
    },
    async preStep(agent, messages, turn) {
      let r = { kind: 'enter', messages }
      for (const fn of listeners['agent/pre-step'] ?? []) r = await fn({ agent, messages, turn, step: 1 }, async () => r)
      return r
    },
    /** @param {string} id @param {{parent?:string, origin?:string, createdAt?:number}} [h] */
    agent(id, h = {}) {
      const agent = {
        id,
        status: 'idle',
        session: { id, log: /** @type {any[]} */ ([]), snapshotEvents() { if (!this.log) throw new Error('unreadable'); return this.log }, header: { id, cwd: '/tmp', createdAt: h.createdAt ?? Date.now(), ...(h.parent ? { parentSession: h.parent } : {}), ...(h.origin ? { origin: h.origin } : {}) } },
        ctx: {
          tools: { register: (t) => { agent.registered.push(t); return () => {} }, restrict: (r) => { agent.restricted.push(r); return () => {} }, guard: (fn) => { agent.guards.push(fn); return () => { agent.guards = agent.guards.filter((g) => g !== fn) } } },
          systemPrompt: { section: () => () => {}, context: (c) => { agent.contexts.push(c); return () => {} } },
        },
        restricted: /** @type {any[]} */ ([]),
        registered: /** @type {any[]} */ ([]),
        guards: /** @type {any[]} */ ([]),
        contexts: /** @type {any[]} */ ([]),
        model: {
          sel: MODEL,
          current() { return this.sel },
          select(s) {
            this.sel = s
            env.selections.push([id, s])
            env.emit(agent.session, 'model/selection', s)
          },
        },
        inbox: {
          nextTurn: /** @type {any[]} */ ([]),
          nextStep: /** @type {any[]} */ ([]),
          remove(mid) {
            for (const q of [agent.inbox.nextTurn, agent.inbox.nextStep]) {
              const j = q.findIndex((m) => m.id === mid)
              if (j >= 0 && q === agent.inbox.nextStep) {
                q.splice(j, 1)
                env.removed.push(mid)
                return true
              }
            }
            const i = agent.inbox.nextTurn.findIndex((m) => m.id === mid)
            if (i < 0) return false
            agent.inbox.nextTurn.splice(i, 1)
            env.removed.push(mid)
            return true
          },
        },
        followup(m) {
          env.followups.push({ id, msg: m })
          agent.inbox.nextTurn.push(m)
        },
        steer(m) { env.steers.push({ id, msg: m }) },
        inject(m) { env.injects.push({ id, msg: m }) },
        cancel(_c, opts) {
          env.cancels.push(id)
          env.cancelOpts.push(opts ?? null)
        },
        whenIdle: async () => {},
      }
      live.set(id, agent)
      return agent
    },
    /** Start a turn whose admitted messages are `msgs`. */
    startTurn(agent, ...msgs) {
      const n = (turnN.get(agent.id) ?? 0) + 1
      turnN.set(agent.id, n)
      agent.status = 'running'
      const ids = new Set(msgs.map((m) => m.id))
      agent.inbox.nextTurn = agent.inbox.nextTurn.filter((m) => !ids.has(m.id))
      env.emit(agent.session, 'turn/start', { turn: n })
      for (const m of msgs) env.emit(agent.session, 'user/message', m)
      return n
    },
    call(agent, turn, usage = {}, textOut = 'ok') { env.emit(agent.session, 'assistant/message', { turn, usage, message: { content: textOut === null ? [] : [{ type: 'text', text: textOut }] } }) },
    endTurn(agent, turn, kind = 'completed', extra = {}) {
      agent.status = 'idle'
      env.emit(agent.session, 'turn/end', { turn, reason: { kind, ...extra } })
    },
    live,
  }
  const services = {
    agents: { get: (id) => live.get(id), list: () => [...live.values()] },
    tools: { getAll: () => [{ name: 'read' }, { name: 'bash' }], include: (registry) => { env.mainRegistry = registry; return () => {} } },
    agentPresets: { register: async () => async () => {}, mount: async () => {}, list: async () => [], serviceFor: () => undefined },
    approval: { overrideOf: (s) => env.approval.get(s.id), config: { policy: 'ask' } },
    sandboxPolicy: { overrideOf: () => 'workspace-write' },
    sessionPersistence: { list: async () => [], stat: async (id) => (id === 'gone' || env.missing.has(id) ? undefined : { id }) },
    workspaceRegistry: {
      list: () => [{ id: 'w', path: '/tmp', sessionIds: [] }],
      get: (id) => (id === 'w' ? { id: 'w', path: '/tmp', sessionIds: [] } : undefined),
      resolveByPath: async () => ({ id: 'w', path: '/tmp', sessionIds: [] }),
      get archivedSessionIds() { return env.archived },
      async archiveSession(id, opts) {
        env.archived.push(id)
        if (opts?.stopActivity) live.get(id)?.cancel({ kind: 'archive' })
      },
    },
    sessionController: {
      resolveAgent: async (id) => ({ agent: live.get(id) ?? (env.missing.has(id) ? undefined : env.agent(id)) }),
      async create(req) {
        const sid = `s_new_${++sessN}`
        env.created.push({ sid, ...req })
        return { sessionId: sid }
      },
      rename: async ({ sessionId, title }) => { env.titles.push([sessionId, title]) },
    },
    sessionTitle: { rename: (session, title) => { env.titles.push([session.id, title]) } },
    workingDirectory: {
      async set(agent, path) {
        env.cwds.push([agent.id, path])
        agent.inbox.nextStep.push({ id: `wd_${agent.id}`, source: { kind: 'working-directory' } })
        return path
      },
    },
    systemPrompt: {
      context(c) {
        ;(env.globalContexts ??= []).push(c)
        return () => {}
      },
    },
  }
  const ctx = {
    get: (name) => services[name],
    on(name, fn) {
      ;(listeners[name] ??= []).push(fn)
      return () => {
        listeners[name] = (listeners[name] ?? []).filter((f) => f !== fn)
      }
    },
  }
  const dshModules = {
    defineTool: (spec) => spec,
    AgentToolRegistry: class {
      constructor() { this.tools = []; this.sets = new Map() }
      register(t) { this.tools.push(t); return () => {} }
      set(agent, names) { this.sets.set(agent.id, names) }
    },
    createUserMessage: (m) => ({ ...m, id: `msg_${++msgN}` }),
    setApprovalPolicy: (session, policy) => {
      // Like DSH: a session cannot append while it is publishing an event.
      if (env.emitting) throw new Error('append during event publication')
      env.approval.set(session.id, policy)
      env.approvalWrites.push([session.id, policy])
    },
    setSandboxMode: () => {},
  }
  env.fire = (name, ...args) => { for (const fn of [...(listeners[name] ?? [])]) fn(...args) }
  return { env, ctx, dshModules, services }
}

/** Runtime with a bound main conversation 's_main' and one channel 'T' with its conversation 's_ch'. */
async function setup(t, { config = {}, bind = true, withChannel = true, telemetry, listWorkspaces } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'td-rt-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createStore({ backend: createMemoryBackend({ config: { mainModel: MODEL, channelModel: MODEL, ...config } }) })
  await store.load()
  await ops.ensureBuiltinChannelsOp(store)
  // Both built-ins already have conversations, so startup does not create one in the background.
  await ops.patchChannelRuntimeOp(store, { id: 'conversation', patch: { sessionId: 's_conv', sessionTitle: '渠道 · Conversations' } })
  await ops.patchChannelRuntimeOp(store, { id: 'machine', patch: { sessionId: 's_machine', sessionTitle: '渠道 · Local environment' } })
  const f = fakeDsh()
  const main = bind ? f.env.agent('s_main') : null
  f.env.agent('s_conv')
  f.env.agent('s_machine')
  if (bind) await ops.patchStateRuntimeOp(store, { mainSessionId: 's_main', mainWorkspaceId: 'w' })
  let chId = null
  let child = null
  if (withChannel) {
    const res = await ops.createChannelOp(store, { body: { name: 'T', tools: ['read'], shell: false } })
    chId = res.channel.id
    await ops.patchChannelRuntimeOp(store, { id: chId, patch: { sessionId: 's_ch', sessionTitle: '渠道 · T' } })
    child = f.env.agent('s_ch')
  }
  const cfg = createConfigService({ backend: storeConfigBackend(store) })
  const clock = { offset: 0 }
  const rt = createAgentRuntime({ ctx: f.ctx, store, config: cfg, telemetry, listWorkspaces, logger: {}, dataDir: dir, dshModules: f.dshModules, now: () => Date.now() + clock.offset })
  await rt.start()
  t.after(() => rt.stop())
  return { store, rt, f, main, child, chId, cfg, clock, dir }
}

const tick = () => new Promise((r) => setTimeout(r, 5))
const calls = (store) => Object.values(store.getState().usage).reduce((n, d) => n + d.calls, 0)
async function waitFor(fn) {
  for (let i = 0; i < 100 && !fn(); i++) await tick()
}
const wakeInput = { reason: 'no-script', pending: [], anchors: [], remainingBudget: 10 }
const ctxOf = (store) => buildMainWakeContext({ state: store.getState(), eventsById: new Map(), channels: [], dshWorkspaces: [], config: { budgetUnits: 300 }, now: Date.now(), tz: 0 })
const steerText = (f, i = 0) => f.env.steers[i]?.msg.content[0].text ?? ''

// ---------------------------------------------------------------------------

test('binding states (pure)', () => {
  const base = { sessionId: 's', workspaceId: 'w', archived: false, workspaceExists: true, logExists: true }
  assert.equal(mainBindingState(base), 'ok')
  assert.equal(mainBindingState({ ...base, sessionId: null }), 'never-created')
  assert.equal(mainBindingState({ ...base, archived: true }), 'archived')
  assert.equal(mainBindingState({ ...base, workspaceExists: false }), 'workspace-missing')
  assert.equal(mainBindingState({ ...base, logExists: false }), 'log-missing')
  assert.equal(mainBindingState({ ...base, logExists: null }), 'ok', 'unknown log state is not treated as missing')
})

// ---------------------------------------------------------------------------
// channel conversations

test('a new channel gets an ordinary conversation in the plugin workspace: channel preset, title, state directory as working directory, channel model', async (t) => {
  const { store, rt, f, dir } = await setup(t, { config: { channelModel: { provider: 'p', model: 'cheap' } } })
  const res = await ops.createChannelOp(store, { body: { name: 'GitHub', tools: ['read'] } })
  const out = await rt.ensureChannelSession(res.channel.id)
  assert.equal(out.created, true)
  const req = f.env.created.at(-1)
  assert.deepEqual([req.workspaceId, req.agentPreset], ['w', 'task-discovery-channel'])
  const ch = store.getChannel(res.channel.id)
  assert.equal(ch.sessionId, out.sessionId)
  assert.equal(ch.sessionTitle, 'Channel · GitHub')
  assert.deepEqual(f.env.titles.at(-1), [out.sessionId, 'Channel · GitHub'])
  assert.deepEqual(f.env.cwds.at(-1), [out.sessionId, join(dir, 'workspace', 'channels', res.channel.id, 'state')])
  assert.deepEqual(f.env.live.get(out.sessionId).model.current(), { provider: 'p', model: 'cheap' })
  assert.ok(f.env.live.get(out.sessionId).restricted.some((r) => Array.isArray(r.allow) && r.allow.includes('read') && !r.allow.includes('bash')), 'whitelist in force')
  // idempotent while the conversation is usable
  assert.equal((await rt.ensureChannelSession(res.channel.id)).sessionId, out.sessionId)
  assert.equal(f.env.created.length, 1)
  assert.equal(rt.channelSessionState(res.channel.id), 'ok')
})

test('a channel whose conversation was archived or lost gets a new one the next time it runs', async (t) => {
  const { store, rt, f, chId } = await setup(t)
  f.env.archived.push('s_ch')
  assert.equal(rt.channelSessionState(chId), 'archived')
  const p = rt.wakeChannel(chId, wakeInput)
  await waitFor(() => f.env.followups.length)
  const sid = store.getChannel(chId).sessionId
  assert.notEqual(sid, 's_ch')
  const agent = f.env.live.get(sid)
  const n = f.env.startTurn(agent, f.env.followups[0].msg)
  f.env.endTurn(agent, n)
  assert.equal((await p).ok, true)
  f.env.missing.add(sid)
  await rt.refreshBinding()
  assert.equal(rt.channelSessionState(chId), 'missing')
  await rt.ensureChannelSession(chId)
  assert.notEqual(store.getChannel(chId).sessionId, sid)
})

test('遥测只记录插件轮次计数、成功产出和新报告渠道，不含工具参数或文本', async (t) => {
  const turns = [], reports = []
  const h = await setup(t, { telemetry: { turn: row => turns.push(row), report: (...args) => reports.push(args) } })
  const { rt, f, main, store, chId, clock } = h
  const p = rt.deliverToMain({ source: 'feedback', wakeContext: ctxOf(store) })
  await waitFor(() => f.env.followups.length)
  const n = f.env.startTurn(main, f.env.followups[0].msg)
  const create = f.env.mainRegistry.tools.find(tool => tool.name === 'td_event_create')
  f.env.emit(main.session, 'assistant/message', { turn: n, usage: { inputTokens: 7, outputTokens: 9, cacheReadTokens: 2, cacheWriteTokens: 5 }, message: { content: [
    { type: 'tool-call', name: 'td_event_create', arguments: '私密参数' }, { type: 'tool-call', name: 'td_event_create' },
  ] } })
  await assert.rejects(create.execute({}))
  await create.execute({ scope: 'global', title: '内部标题', prompt: '私密提示', channelId: chId, icon: '📌', trigger: 'incoming', action: 'reply', urgency: 'within_48h' })
  clock.offset += 200
  f.env.call(main, n, {}, '私密回答')
  f.env.endTurn(main, n)
  await p
  assert.equal(turns.length, 1)
  const { at, durationMs } = turns[0]
  assert.ok(at > 0 && durationMs >= 200)
  assert.deepEqual(turns[0], { at, durationMs, origin: 'feedback', reason: 'feedback', calls: 2, tools: 2, input: 7, output: 9, cache: 2, cacheWrite: 5, stopped: null, produced: 1, guard: null, reviewAsks: 0 })
  await report(h, chId, '私密报告', { batch: false })
  await report(h, chId, '静默', { batch: false, quiet: true })
  assert.deepEqual(reports, [[chId, false], [chId, true]])
  assert.equal(turns[1].reason, 'no-script')
  assert.equal(turns[1].origin, 'channel')
  assert.equal(turns[1].produced, 0)
})

test('wake: a plugin message in the channel conversation; the turn that admits it is metered; context notices do not make it busy', async (t) => {
  const { store, rt, f, child, chId } = await setup(t, { config: { budgetUnits: 1 } })
  child.inbox.nextStep.push({ id: 'wd', source: { kind: 'working-directory' } })
  const p = rt.wakeChannel(chId, wakeInput)
  await waitFor(() => f.env.followups.length)
  const m = f.env.followups[0].msg
  assert.equal(m.source.kind, 'task-discovery')
  const n = f.env.startTurn(child, m)
  f.env.call(child, n, { inputTokens: 2, outputTokens: 1 })
  f.env.call(child, n, { inputTokens: 3, outputTokens: 1 })
  assert.deepEqual(f.env.injects, [], 'crossing the daily cap must not inject a notice')
  assert.deepEqual(f.env.cancels, [])
  f.env.endTurn(child, n)
  const r = await p
  assert.equal(r.ok, true)
  assert.equal(r.calls, 2)
  await tick()
  assert.equal(calls(store), 2)
  assert.equal(rt.channelStatus(chId).idle, true)
})

test('wake: one target is never woken twice at once; a running conversation is busy', async (t) => {
  const { rt, f, child, chId } = await setup(t)
  const p1 = rt.wakeChannel(chId, wakeInput)
  const r2 = await rt.wakeChannel(chId, wakeInput)
  assert.equal(r2.stopped, 'busy')
  await waitFor(() => f.env.followups.length)
  const n = f.env.startTurn(child, f.env.followups[0].msg)
  f.env.endTurn(child, n)
  await p1
  child.status = 'running'
  f.env.emit(child.session, 'turn/start', { turn: 9 })
  assert.equal((await rt.wakeChannel(chId, wakeInput)).stopped, 'busy')
  assert.equal(f.env.followups.length, 1)
})

test('frozen: no main conversation, no channel wake', async (t) => {
  const { rt, f, chId } = await setup(t)
  f.env.archived.push('s_main')
  const r = await rt.wakeChannel(chId, wakeInput)
  assert.equal(r.ok, false)
  assert.match(r.error, /main conversation missing/)
  assert.equal(f.env.followups.length, 0)
})

test('a disabled channel does not run: its steps are stopped before any model call (the user\'s own message too); it cannot be woken or asked', async (t) => {
  const { store, rt, f, child, chId } = await setup(t)
  await ops.updateChannelOp(store, { id: chId, body: { enabled: false }, actor: 'ui' })
  const userMsg = { id: 'u', source: { kind: 'user', rpcId: 'gui' } }
  assert.deepEqual(await f.env.preStep(child, [userMsg], 1), { kind: 'reject' })
  assert.equal((await f.env.preStep(f.env.live.get('s_main'), [userMsg], 1)).kind, 'enter', 'other conversations are not affected')
  assert.match((await rt.wakeChannel(chId, wakeInput)).error, /disabled/)
  assert.equal((await rt.askChannel(chId, 'q')).code, 'disabled')
  assert.equal(f.env.followups.length, 0)
  // the stopped turn is not relayed
  f.env.emit(child.session, 'turn/start', { turn: 1 })
  f.env.endTurn(child, 1, 'blocked')
  await tick()
  assert.equal(f.env.steers.length, 0)
  // nothing is left in the conversation
  await f.env.preStep(child, [userMsg], 2)
  assert.equal(f.env.injects.length, 0)
})

// ---------------------------------------------------------------------------
// relaying channel turns

async function deliverSnapshot({ rt, f, store, main }, source = 'report', relays = store.getState().pendingRelays) {
  const start = f.env.followups.length
  const wake = rt.deliverToMain({ source, wakeContext: ctxOf(store), relays, relaysDropped: store.getState().pendingRelaysDropped })
  await waitFor(() => f.env.followups.length > start)
  const { id, msg } = f.env.followups[start]
  assert.equal(id, 's_main')
  const turn = f.env.startTurn(main, msg)
  assert.equal(rt.currentTurnSourceForTest(), source)
  f.env.call(main, turn)
  f.env.endTurn(main, turn)
  assert.equal((await wake).ok, true)
  return msg.content[0].text
}

test('报告单独开启主轮，按快照汇入插件提示和最终回答，不提前出队', async (t) => {
  const env = await setup(t)
  const { rt, f, child, chId, store } = env
  const p = rt.wakeChannel(chId, wakeInput)
  await waitFor(() => f.env.followups.length)
  const n = f.env.startTurn(child, f.env.followups[0].msg)
  f.env.call(child, n, {}, 'Found PR #12.')
  f.env.call(child, n, {}, null)
  f.env.call(child, n, {}, 'It needs a review.')
  f.env.endTurn(child, n)
  await p
  await rt.waitForRelays()
  assert.equal(f.env.steers.length + f.env.injects.length, 0)
  assert.equal(store.getState().pendingRelays.length, 1)
  const text = await deliverSnapshot(env)
  assert.match(text, new RegExp(`<channel-report channel="${chId}" name="T" at="[^"]+" started="plugin">\\nPlugin: `))
  assert.match(text, /Channel: It needs a review\.\n<\/channel-report>/)
  assert.doesNotMatch(text, /Found PR/)
  assert.match(text, /Plugin wake \(report\)/)
  assert.equal(store.getState().pendingRelays.length, 1)
})

test('用户渠道轮连同原话和回答回传；空轮和错误不回传', async (t) => {
  const env = await setup(t)
  const { store, rt, f, child } = env
  const n = f.env.startTurn(child, { id: 'u', source: { kind: 'user', rpcId: 'gui' }, content: [{ type: 'text', text: 'Any news?' }] })
  f.env.call(child, n, {}, 'Here is what I found.')
  f.env.endTurn(child, n)
  const n2 = f.env.startTurn(child, { id: 'u2', source: { kind: 'user', rpcId: 'gui' } })
  f.env.endTurn(child, n2)
  const n3 = f.env.startTurn(child, { id: 'u3', source: { kind: 'user', rpcId: 'gui' } })
  f.env.endTurn(child, n3, 'error', { error: { code: 'rate_limit', message: 'slow down' } })
  await rt.waitForRelays()
  assert.equal(calls(store), 0)
  const text = await deliverSnapshot(env, 'feedback')
  assert.equal(store.getState().pendingRelays.length, 1)
  assert.match(text, /started="user">\nUser: Any news\?\n\nChannel: Here is what I found\./)
  assert.equal(f.env.followups.length, 1)
})

test('relay: td_channel_ask returns the whole turn\'s text as the answer and is not relayed again', async (t) => {
  const { rt, f, child, chId, store } = await setup(t)
  const p = rt.askChannel(chId, 'How many items?')
  await waitFor(() => f.env.followups.length)
  assert.match(f.env.followups[0].msg.content[0].text, /Question from the main agent/)
  const n = f.env.startTurn(child, f.env.followups[0].msg)
  f.env.call(child, n, {}, 'Two.')
  f.env.call(child, n, {}, 'Both new.')
  f.env.endTurn(child, n)
  const r = await p
  assert.equal(r.ok, true)
  assert.equal(r.answer, 'Two.\n\nBoth new.')
  await rt.waitForRelays()
  assert.deepEqual(store.getState().pendingRelays, [])
  assert.equal(f.env.steers.length, 0)
  const next = f.env.startTurn(child, { id: 'u', source: { kind: 'user' }, content: [{ type: 'text', text: 'Which?' }] })
  f.env.call(child, next, {}, 'A and B.')
  f.env.endTurn(child, next)
  await rt.waitForRelays()
  assert.deepEqual(store.getState().pendingRelays.map(r => r.text), [
    `Main agent: ${f.env.followups[0].msg.content[0].text}\n\nChannel: Both new.\n\nUser: Which?\n\nChannel: A and B.`,
  ])
})

async function report({ rt, f, store }, id, text, { batch = true, quiet = false } = {}) {
  const agent = f.env.live.get(store.getChannel(id).sessionId)
  const start = f.env.followups.length
  const wake = rt.wakeChannel(id, { ...wakeInput, batch })
  await waitFor(() => f.env.followups.slice(start).some(x => x.id === agent.id))
  const turn = f.env.startTurn(agent, f.env.followups.slice(start).find(x => x.id === agent.id).msg)
  if (quiet) await agent.registered.find(x => x.name === 'td_nothing_new').execute({})
  f.env.call(agent, turn, {}, text)
  f.env.endTurn(agent, turn)
  await wake
}

test('段外手动、普通、静默都排队；预算恢复、重新启用不旁路转交', async (t) => {
  const env = await setup(t)
  const { rt, f, store, chId, cfg } = env
  await report(env, chId, '第一条')
  await report(env, chId, '手动检查', { batch: false })
  await rt.waitForRelays()
  const snapshot = store.getState().pendingRelays.slice()
  await Promise.all([report(env, 'conversation', '第二条'), report(env, 'machine', '无更新', { quiet: true })])
  await rt.waitForRelays()
  await cfg.update({ budgetUnits: 1, enabled: false }, { actor: 'ui', turnSource: null })
  await cfg.update({ budgetUnits: 300, enabled: true }, { actor: 'ui', turnSource: null })
  await tick()
  assert.equal(f.env.steers.length + f.env.injects.length, 0)
  assert.equal(store.getState().pendingRelays.find(r => r.channelId === 'machine').quiet, true)
  assert.equal(store.getState().awayReports.at(-1).text, '第二条')
  const text = await deliverSnapshot(env, 'report', snapshot)
  assert.match(text, /第一条[\s\S]*手动检查/)
  assert.doesNotMatch(text, /第二条|无更新/)
  assert.equal(store.getState().pendingRelays.length, 4)
})

test('渠道背景工具无参数，有新内容的背景报告保留正文并排队', async (t) => {
  const { child, f, rt, store, chId } = await setup(t)
  const tool = child.registered.find(x => x.name === 'td_mark_background')
  assert.deepEqual(tool.parameters, {})
  const n = f.env.startTurn(child, { id: 'u', source: { kind: 'user', rpcId: 'gui' } })
  await tool.execute({})
  f.env.call(child, n, {}, '团队新增了一份参考文档。')
  f.env.endTurn(child, n)
  await rt.waitForRelays()
  const [r] = store.getState().pendingRelays
  assert.equal(r.background, true)
  assert.ok(!r.quiet && !r.urgent)
  assert.equal(r.text, 'Channel: 团队新增了一份参考文档。')
  assert.equal(store.getChannel(chId).lastNewReportAt, r.at)
  assert.equal(f.env.steers.length + f.env.injects.length, 0)
})

test('渠道加急工具要求事实和原件，截止时间选填；加急仍排队', async (t) => {
  const { child, f, rt, store } = await setup(t)
  const tool = child.registered.find(x => x.name === 'td_mark_urgent')
  assert.equal(tool.parameters.evidence.required, true)
  assert.equal(tool.parameters.source.required, true)
  assert.equal('required' in tool.parameters.deadline, false)
  const n = f.env.startTurn(child, { id: 'u', source: { kind: 'user', rpcId: 'gui' } })
  await assert.rejects(async () => tool.execute({ evidence: ' ', source: 'm1' }))
  await assert.rejects(async () => tool.execute({ evidence: '等答复' }))
  await tool.execute({ evidence: '负责人等答复', source: 'm1', deadline: '今日 16:00' })
  f.env.call(child, n, {}, '确认面试时间')
  f.env.endTurn(child, n)
  await rt.waitForRelays()
  const [r] = store.getState().pendingRelays
  assert.equal(r.urgent, true)
  assert.match(r.text, /负责人等答复\nSource: m1\nDeadline: 今日 16:00\n\nChannel: 确认面试时间/)
  assert.equal(f.env.steers.length + f.env.injects.length, 0)
})

test('relay: td_nothing_new is registered in every channel and quiets only its own, normally ended turn', async (t) => {
  const { store, rt, f, child, chId } = await setup(t)
  const td = child.registered.find((x) => x.name === 'td_nothing_new')
  assert.ok(td, 'registered in an ordinary channel')
  assert.ok(f.env.live.get('s_conv').registered.some((x) => x.name === 'td_nothing_new'), 'and in the conversation channel')
  // the whitelist ['read'] does not name it: it is the channel's own tool, left out of the allow list
  assert.ok(child.restricted.every((r) => !(r.allow ?? []).includes('td_nothing_new')))
  f.env.archived.push('s_main')
  await rt.refreshBinding()
  for (const [i, text] of ['Nothing new.', 'New mail.', '', ''].entries()) {
    const n = f.env.startTurn(child, { id: `u${i}`, source: { kind: 'user', rpcId: 'gui' } })
    if (i !== 1) assert.match(await td.execute({}), /Noted/)
    if (text) f.env.call(child, n, {}, text)
    f.env.endTurn(child, n, i === 3 ? 'error' : 'completed')
    await rt.waitForRelays()
    if (i === 0) assert.equal(store.getChannel(chId).lastNewReportAt, undefined)
    if (i === 1) assert.equal(typeof store.getChannel(chId).lastNewReportAt, 'number')
  }
  f.env.archived.length = 0
  await rt.refreshBinding()
  await tick()
  assert.equal(f.env.steers.length + f.env.injects.length, 0)
  assert.deepEqual(store.getState().pendingRelays.map(r => Boolean(r.quiet)), [true, false])
})

test('a channel report opens an unattended main turn: approval never, metered, restored once', async (t) => {
  const { store, rt, f, main } = await setup(t)
  const notice = { id: 'n1', source: { kind: 'task-discovery', form: 'notice', summary: 'Channel "T" report' } }
  const n = f.env.startTurn(main, notice)
  await f.env.preStep(main, [notice], n)
  assert.equal(f.env.approval.get('s_main'), 'never')
  assert.equal(rt.currentTurnSourceForTest(), 'report')
  f.env.call(main, n)
  f.env.endTurn(main, n)
  await waitFor(() => !store.getState().approvalRestore)
  assert.equal(f.env.approval.get('s_main'), 'ask')
  await tick()
  assert.equal(calls(store), 1)
})

// ---------------------------------------------------------------------------
// delete and merge

test('delete: the conversation is stopped and archived, files removed, tombstone kept; merge moves events; built-in refused', async (t) => {
  const { store, rt, f, chId, dir } = await setup(t)
  const other = (await ops.createChannelOp(store, { body: { name: 'U' } })).channel
  const chDir = join(dir, 'workspace', 'channels', chId)
  await mkdir(join(chDir, 'scripts'), { recursive: true })
  await writeFile(join(chDir, 'scripts', 'a.js'), 'x')
  const ev = await ops.createEventOp(store, { input: { title: 'E', prompt: 'p', channelId: chId }, scope: 'global', config: { listCap: 6 } })
  const res = await rt.deleteChannel(chId, { mergeInto: other.id, actor: 'ui' })
  assert.deepEqual(res, { ok: true, archived: true, filesRemoved: true, moved: 1 })
  assert.ok(f.env.archived.includes('s_ch'))
  assert.ok(f.env.cancels.includes('s_ch'), 'stopped')
  await assert.rejects(stat(chDir))
  assert.equal(store.getEvent(ev.event.id).channelId, other.id)
  const tomb = store.getChannel(chId)
  assert.deepEqual([tomb.deleted, tomb.name, tomb.sessionId, tomb.scripts.length], [true, 'T', null, 0])
  assert.equal((await rt.deleteChannel('conversation')).code, 'builtin-channel')
  assert.equal((await rt.deleteChannel(chId)).code, 'not-found')
})

test('scripts move with their progress; the files they name are copied under the target', async (t) => {
  const { store, rt, chId, dir } = await setup(t)
  const to = (await ops.createChannelOp(store, { body: { name: 'U' } })).channel
  const fromDir = join(dir, 'workspace', 'channels', chId)
  await mkdir(join(fromDir, 'scripts'), { recursive: true })
  await writeFile(join(fromDir, 'scripts', 'gh.js'), 'console.log(1)')
  await ops.updateChannelOp(store, { id: chId, body: { scripts: [{ argv: ['node', 'scripts/gh.js'] }, { argv: ['node', join(fromDir, 'scripts', 'gh.js')] }] } })
  const ids = store.getChannel(chId).scripts.map((s) => s.id)
  const res = await rt.moveScripts({ from: chId, to: to.id, scriptIds: ids })
  assert.equal(res.ok, true)
  assert.deepEqual(res.copied, ['scripts/gh.js'])
  assert.equal(await readFile(join(dir, 'workspace', 'channels', to.id, 'scripts', 'gh.js'), 'utf8'), 'console.log(1)')
  assert.deepEqual(store.getChannel(to.id).scripts.map((s) => s.argv), [['node', 'scripts/gh.js'], ['node', join(dir, 'workspace', 'channels', to.id, 'scripts', 'gh.js')]])
  assert.equal(store.getChannel(chId).scripts.length, 0)
})

// ---------------------------------------------------------------------------
// plugin wakes of the main agent (feedback, discovery): approval on every path

const restored = async (store, f) => {
  await waitFor(() => !store.getState().approvalRestore)
  assert.equal(store.getState().approvalRestore ?? null, null)
  assert.equal(f.env.approval.get('s_main'), 'ask')
  assert.equal(f.env.approvalWrites.filter(([sid, p]) => sid === 's_main' && p === 'ask').length, 1, 'restored exactly once')
}

test('plugin wake: completed turn restores approval once; the user slipping in first is not metered', async (t) => {
  const { store, rt, f, main } = await setup(t)
  const p = rt.deliverToMain({ source: 'feedback', reports: [], feedback: [], wakeContext: ctxOf(store), remainingBudget: 10 })
  await waitFor(() => f.env.followups.length)
  assert.equal(f.env.approval.get('s_main'), 'never')
  const u = f.env.startTurn(main, { id: 'u1', source: { kind: 'user', rpcId: 'gui' } })
  f.env.call(main, u)
  f.env.endTurn(main, u)
  // the plugin message is still queued behind the user's turn: it runs next
  await tick()
  assert.equal(calls(store), 0, "the user's turn is not metered")
  const n = f.env.startTurn(main, f.env.followups[0].msg)
  f.env.call(main, n)
  f.env.endTurn(main, n)
  const r = await p
  assert.equal(r.ok, true)
  assert.equal(r.calls, 1)
  await restored(store, f)
})

test('plugin wake: cancelled turn restores approval', async (t) => {
  const { store, rt, f, main } = await setup(t)
  const p = rt.deliverToMain({ source: 'feedback', reports: [], feedback: [], wakeContext: ctxOf(store), remainingBudget: 10 })
  await waitFor(() => f.env.followups.length)
  const n = f.env.startTurn(main, f.env.followups[0].msg)
  f.env.endTurn(main, n, 'aborted')
  assert.equal((await p).stopped, 'aborted')
  await restored(store, f)
})

test('plugin wake: the plugin stopping mid-turn restores approval; cancels keep the inbox', async (t) => {
  const { store, rt, f, main } = await setup(t)
  const p = rt.deliverToMain({ source: 'feedback', reports: [], feedback: [], wakeContext: ctxOf(store), remainingBudget: 10 })
  await waitFor(() => f.env.followups.length)
  f.env.startTurn(main, f.env.followups[0].msg)
  await rt.stop()
  await p
  assert.ok(f.env.cancelOpts.every((o) => o && o.keepInbox === true))
  await restored(store, f)
})

/** Simulate a crash mid-turn: the runtime is gone, the switch to never and its record stay. */
async function crashMidTurn(t, store, f, rt, { keepLive }) {
  await rt.stop()
  f.env.approval.set('s_main', 'never')
  f.env.approvalWrites.length = 0
  await ops.patchStateRuntimeOp(store, { approvalRestore: { sessionId: 's_main', policy: 'ask' } })
  if (!keepLive) f.env.live.delete('s_main')
  const rt2 = createAgentRuntime({ ctx: f.ctx, store, config: createConfigService({ backend: storeConfigBackend(store) }), logger: {}, dataDir: '/tmp/td-rt-crash', dshModules: f.dshModules })
  t.after(() => rt2.stop())
  return rt2
}

test('crash recovery: a leftover approval record is restored when the next instance starts with the main agent live', async (t) => {
  const { store, f, rt } = await setup(t)
  const rt2 = await crashMidTurn(t, store, f, rt, { keepLive: true })
  await rt2.start()
  await restored(store, f)
})

test('crash recovery: a leftover approval record waits until its session comes up (agent/created), then is restored once', async (t) => {
  const { store, f, rt } = await setup(t)
  const rt2 = await crashMidTurn(t, store, f, rt, { keepLive: false })
  await rt2.start()
  await tick()
  assert.equal(f.env.approval.get('s_main'), 'never', 'not live yet: nothing to restore')
  assert.deepEqual(store.getState().approvalRestore, { sessionId: 's_main', policy: 'ask' }, 'the record is kept')
  // another session coming up does not touch it
  f.env.createdEvent(f.env.agent('s_other'))
  await tick()
  assert.ok(store.getState().approvalRestore)
  f.env.createdEvent(f.env.agent('s_main'))
  await restored(store, f)
})

test('crash recovery: a plugin turn that ended while its record was being written leaves no switch behind', async (t) => {
  const { store, f, main } = await setup(t)
  const notice = { id: 'n1', source: { kind: 'task-discovery', form: 'notice', summary: 'Channel "T" report' } }
  const n = f.env.startTurn(main, notice)
  const pre = f.env.preStep(main, [notice], n)
  f.env.endTurn(main, n)
  await pre
  await tick()
  assert.notEqual(f.env.approval.get('s_main'), 'never', 'not switched after its end')
  // a record that may be left over holds the user's policy and is settled by the next plugin turn
  const notice2 = { id: 'n2', source: { kind: 'task-discovery', form: 'notice', summary: 'Channel "T" report' } }
  const n2 = f.env.startTurn(main, notice2)
  await f.env.preStep(main, [notice2], n2)
  assert.equal(f.env.approval.get('s_main'), 'never')
  f.env.endTurn(main, n2)
  await waitFor(() => !store.getState().approvalRestore)
  assert.equal(store.getState().approvalRestore ?? null, null)
  assert.equal(f.env.approval.get('s_main'), 'ask')
})

test('plugin wake: busy main is not woken and leaves no record', async (t) => {
  const { store, rt, f, main } = await setup(t)
  main.status = 'running'
  const r = await rt.deliverToMain({ source: 'feedback', reports: [], feedback: [], wakeContext: ctxOf(store), remainingBudget: 10 })
  assert.equal(r.stopped, 'busy')
  assert.equal(store.getState().approvalRestore ?? null, null)
  assert.equal(f.env.followups.length, 0)
})

test('feedback drop counts: only what the wake reported is subtracted', async (t) => {
  const { store, rt, f, main } = await setup(t)
  await store.transact((tx) => { tx.state.feedbackDropped = 3 })
  const wakeContext = ctxOf(store)
  assert.equal(wakeContext.dropped.feedback, 3)
  await store.transact((tx) => { tx.state.feedbackDropped = 5 })
  const p = rt.deliverToMain({ source: 'feedback', reports: [], feedback: [], wakeContext, remainingBudget: 10 })
  await waitFor(() => f.env.followups.length)
  const n = f.env.startTurn(main, f.env.followups[0].msg)
  f.env.endTurn(main, n)
  assert.equal((await p).ok, true)
  await waitFor(() => store.getState().feedbackDropped !== 5)
  assert.equal(store.getState().feedbackDropped, 2)
})

// ---------------------------------------------------------------------------
// main binding

test('Desktop auto language names new workspaces and sessions; explicit preferences win without renaming', async t => {
  const { store, rt, f, cfg } = await setup(t, { bind: false, withChannel: false })
  assert.equal(rt.language(), 'en')
  await ops.patchStateRuntimeOp(store, { uiLocale: 'zh' })
  const registry = f.services.workspaceRegistry
  registry.resolveByPath = async () => undefined
  let workspace
  registry.create = async (path, name) => { workspace = name; return { id: 'w', path } }
  const fresh = (await ops.createChannelOp(store, { body: { name: '邮件' } })).channel
  const { sessionId } = await rt.createMain()
  assert.equal(workspace, '任务发现&推荐')
  assert.equal(store.getChannel(fresh.id).sessionTitle, '渠道 · 邮件')
  f.services.settings = { describe: () => [{ ns: 'include:locale', value: { preference: 'fr' } }] }
  assert.equal(rt.language(), 'fr')
  await cfg.update({ outputLanguage: 'de' })
  assert.equal(rt.language(), 'de')
  assert.deepEqual(f.env.titles.filter(([id]) => id === sessionId), [[sessionId, '主对话']])
})

test('binding: a valid main conversation is never replaced; a new one is titled, owes a configuration request, keeps the channels and their conversations', async (t) => {
  const { store, rt, f, chId } = await setup(t)
  await assert.rejects(rt.createMain(), (e) => e.code === 'main-exists')
  f.env.archived.push('s_main')
  assert.equal(rt.mainBinding().state, 'archived')
  assert.equal(rt.openMain(), null)
  const fresh = (await ops.createChannelOp(store, { body: { name: 'New' } })).channel
  const { sessionId } = await rt.createMain()
  assert.notEqual(sessionId, 's_main')
  assert.deepEqual(f.env.titles.find(([s]) => s === sessionId), [sessionId, 'Main conversation'])
  assert.deepEqual(store.getState().kickoffPending, { mainSessionId: sessionId, mode: 'existing', at: store.getState().kickoffPending.at, afterFreeze: true })
  assert.equal(store.getChannel(chId).sessionId, 's_ch', 'channel conversations carry on')
  assert.ok(store.getChannel(fresh.id).sessionId, 'a channel that never had a conversation gets one')
})

test('binding: the saved workspace wins over a same-directory workspace for main and channel creation', async (t) => {
  const { store, rt, f } = await setup(t)
  f.services.workspaceRegistry.resolveByPath = async () => ({ id: 'other', path: '/tmp' })
  f.env.archived.push('s_main')
  await ops.createChannelOp(store, { body: { name: 'New' } })
  await rt.createMain()
  assert.deepEqual(f.env.created.map(req => req.workspaceId), ['w', 'w'])
})

test('binding: a removed workspace falls back to the directory and saves its replacement', async (t) => {
  const { store, rt, f } = await setup(t)
  await ops.patchStateRuntimeOp(store, { mainWorkspaceId: 'w-removed' })
  await rt.createMain()
  assert.equal(f.env.created[0].workspaceId, 'w')
  assert.equal(store.getState().mainWorkspaceId, 'w')
})

test('binding: with no channels of its own the configuration request is a full initialisation', async (t) => {
  const { store, rt, f } = await setup(t, { withChannel: false })
  f.env.archived.push('s_main')
  await rt.createMain()
  assert.equal(store.getState().kickoffPending.mode, 'init')
})

test('binding: never created; a log that disappeared is detected', async (t) => {
  const { store, rt } = await setup(t, { bind: false })
  assert.deepEqual(rt.mainBinding(), { sessionId: null, state: 'never-created' })
  await ops.patchStateRuntimeOp(store, { mainSessionId: 'gone', mainWorkspaceId: 'w' })
  await rt.refreshBinding()
  assert.equal(rt.mainBinding().state, 'log-missing')
  await ops.patchStateRuntimeOp(store, { mainSessionId: 'x', mainWorkspaceId: 'w-removed' })
  await rt.refreshBinding()
  assert.equal(rt.mainBinding().state, 'workspace-missing')
})


// ---------------------------------------------------------------------------
// model sync

test('model sync: quick effort reset wins before the first write commits', async t => {
  const { main, child, cfg, store, chId, f } = await setup(t)
  for (const agent of [main, child]) {
    agent.model.select({ ...MODEL, reasoningEffort: 'high' })
    agent.model.select(MODEL)
  }
  await cfg.update({})
  await store.transact(() => {})
  await tick()
  assert.deepEqual(cfg.get().mainModel, MODEL)
  assert.deepEqual(store.getChannel(chId).model ?? cfg.get().channelModel, MODEL)
  assert.deepEqual([main.model.current(), child.model.current()], [MODEL, MODEL])
  assert.equal(f.env.selections.length, 4, 'intermediate writes must not replay old selections')
})

test('model sync: a late main restore reads the latest effort', async t => {
  const { f, cfg, main } = await setup(t)
  const restore = Promise.withResolvers()
  f.env.live.delete('s_main')
  f.services.sessionController.resolveAgent = () => restore.promise
  await cfg.update({ mainModel: { ...MODEL, reasoningEffort: 'high' } })
  f.env.live.set('s_main', main)
  await cfg.update({ mainModel: MODEL })
  restore.resolve({ agent: main })
  await tick()
  assert.deepEqual(main.model.current(), MODEL)
  assert.deepEqual(cfg.get().mainModel, MODEL)
  assert.deepEqual(f.env.selections, [])
})

test('model sync: channel creation uses the effort chosen while awaiting creation', async t => {
  const { rt, f, cfg, store } = await setup(t)
  const { channel } = await ops.createChannelOp(store, { body: { name: 'new' } })
  const created = Promise.withResolvers(), started = Promise.withResolvers()
  f.services.sessionController.create = () => { started.resolve(); return created.promise }
  const opening = rt.ensureChannelSession(channel.id)
  await started.promise
  const high = { ...MODEL, reasoningEffort: 'high' }
  await cfg.update({ channelModel: high })
  created.resolve({ sessionId: 's_new' })
  const { agent } = await opening
  assert.deepEqual(agent.model.current(), high)
  assert.equal(store.getChannel(channel.id).model, null)
})

test('model sync: effort-only switches round-trip once, including reset to the adapter default', async t => {
  const { cfg, f, main, child, chId, store } = await setup(t)
  const high = { ...MODEL, reasoningEffort: 'high' }
  const low = { ...MODEL, reasoningEffort: 'low' }
  const writes = t.mock.method(cfg, 'update')
  await cfg.update({ mainModel: high, channelModel: low })
  await waitFor(() => main.model.current().reasoningEffort === 'high')
  assert.deepEqual(main.model.current(), high)
  assert.deepEqual(child.model.current(), low)
  assert.equal(store.getChannel(chId).model, null)
  assert.equal(writes.mock.callCount(), 1)
  main.model.select(low)
  child.model.select(high)
  await waitFor(() => cfg.get().mainModel.reasoningEffort === 'low' && store.getChannel(chId).model?.reasoningEffort === 'high')
  assert.deepEqual(cfg.get().mainModel, low)
  assert.deepEqual(store.getChannel(chId).model, high)
  assert.equal(writes.mock.callCount(), 2)
  await cfg.update({ mainModel: MODEL })
  await waitFor(() => !main.model.current().reasoningEffort)
  assert.deepEqual(f.env.selections.filter(([id]) => id === 's_main').map(([, sel]) => sel), [high, low, MODEL])
  assert.equal(writes.mock.callCount(), 3)
})

test('model catalog: unsupported effort is unavailable on both defaults and channel overrides', async t => {
  const { rt, f, cfg, store, chId } = await setup(t)
  const reasoning = { efforts: [{ id: 'low' }, { id: 'custom-X' }] }
  f.services.modelController = { catalog: async () => ({ groups: [{ id: 'p', models: [{ id: 'm', reasoning }] }] }) }
  const [entry] = await rt.listModels()
  assert.deepEqual(entry.reasoningEfforts, ['low', 'custom-X'])
  assert.ok(rt.isModelAvailable({ ...MODEL, reasoningEffort: 'custom-X' }))
  const invalid = { ...MODEL, reasoningEffort: 'high' }
  await cfg.update({ mainModel: invalid, channelModel: invalid })
  await ops.updateChannelOp(store, { id: chId, body: { model: invalid } })
  const problems = rt.problems().filter(p => p.code === 'model-unavailable')
  assert.equal(problems.length, 3)
  for (const p of problems) {
    assert.match(p.message, /high/)
    assert.equal(p.reasoningEffort, 'high')
  }
})

test('model sync: settings switch the loaded conversations; a cold channel switches when it next comes up; user switches are written back', async (t) => {
  const { store, f, main, chId, cfg } = await setup(t)
  const B = { provider: 'p', model: 'b' }
  await cfg.update({ mainModel: B })
  await waitFor(() => f.env.selections.some(([s]) => s === 's_main'))
  assert.deepEqual(main.model.current(), B)
  await tick()
  assert.deepEqual(cfg.get().mainModel, B)
  f.env.live.delete('s_ch')
  await cfg.update({ channelModel: B })
  const cold = f.env.agent('s_ch')
  f.env.createdEvent(cold)
  assert.deepEqual(cold.model.current(), B, 'applied when the conversation comes up')
  const C = { provider: 'p', model: 'c' }
  f.env.emit(main.session, 'model/selection', C)
  await waitFor(() => cfg.get().mainModel?.model === 'c')
  f.env.emit(cold.session, 'model/selection', { provider: 'p', model: 'd' })
  await waitFor(() => store.getChannel(chId).model?.model === 'd')
  assert.deepEqual(store.getChannel(chId).model, { provider: 'p', model: 'd' })
})

test('standing context lists channels with who switched them and their conversation state', async (t) => {
  const { store, rt, chId, f } = await setup(t)
  await ops.updateChannelOp(store, { id: chId, body: { enabled: false }, actor: 'ui' })
  f.env.archived.push('s_conv')
  const text = await rt.standingTextForTest()
  assert.match(text, /name="T" disabled \(by user\)/)
  assert.match(text, /name="Conversations" enabled conversation=archived/)
})

test('the plugin\'s own model selections are not written back; a channel with its own model keeps it', async (t) => {
  const { store, f, main, child, chId, cfg } = await setup(t)
  const B = { provider: 'p', model: 'b' }
  const D = { provider: 'p', model: 'd' }
  let systemWrites = 0
  const update = cfg.update.bind(cfg)
  cfg.update = (patch, opts) => {
    if (opts?.actor === 'system') systemWrites++
    return update(patch, opts)
  }
  await cfg.update({ mainModel: B })
  await waitFor(() => f.env.selections.some(([s, sel]) => s === 's_main' && sel.model === 'b'))
  await ops.updateChannelOp(store, { id: chId, body: { model: D }, actor: 'ui' })
  await waitFor(() => f.env.selections.some(([s, sel]) => s === 's_ch' && sel.model === 'd'))
  await tick()
  assert.deepEqual([main.model.current(), child.model.current()], [B, D])
  assert.deepEqual(cfg.get().mainModel, B)
  assert.deepEqual(store.getChannel(chId).model, D)
  assert.equal(systemWrites, 0, 'no write-back of the plugin\'s own selections')
  // the settings changing again re-selects; a selection failing only warns
  main.model.select = () => { throw new Error('rejected') }
  await cfg.update({ mainModel: MODEL })
  await tick()
  assert.deepEqual(cfg.get().mainModel, MODEL)
})

test('a retry turn is the user\'s; a user turn already open before a reload is read from the log', async (t) => {
  const { store, rt, f, main } = await setup(t)
  const retry = { id: 'r', source: { kind: 'retry', rpcId: 'gui-r' }, content: [] }
  const n = f.env.startTurn(main, retry)
  await f.env.preStep(main, [retry], n)
  assert.equal(rt.isUserTurnForTest(), true)
  assert.equal(f.env.approval.get('s_main'), undefined)
  f.env.endTurn(main, n)
  // reload in the middle of a user turn: the new instance saw no turn/start
  const t2 = { type: 'turn/start', data: { turn: 7 } }
  main.session.log = [t2, { type: 'user/message', data: { id: 'u', source: { kind: 'user', rpcId: 'gui' } } }]
  main.status = 'running'
  const rt2 = createAgentRuntime({ ctx: f.ctx, store, config: createConfigService({ backend: storeConfigBackend(store) }), logger: {}, dataDir: '/tmp/td-rt-x', dshModules: f.dshModules })
  await rt.stop()
  await rt2.start()
  t.after(() => rt2.stop())
  await f.env.preStep(main, [], 7)
  assert.equal(f.env.approval.get('s_main'), undefined, 'no approval switch in the user\'s turn')
  f.env.call(main, 7)
  await tick()
  assert.equal(calls(store), 0, 'not metered')
  // unreadable log: unknown, left alone
  main.session.log = null
  f.env.endTurn(main, 7)
  main.status = 'running'
  await f.env.preStep(main, [], 8)
  assert.equal(f.env.approval.get('s_main'), undefined)
})

test('discovery does not request a script for a disabled machine channel', async (t) => {
  const { store, rt, f, main } = await setup(t)
  await ops.updateChannelOp(store, { id: 'machine', body: { enabled: false }, actor: 'ui' })
  const p = rt.deliverToMain({ source: 'discovery', wakeContext: ctxOf(store), firstDiscovery: false })
  await waitFor(() => f.env.followups.length)
  const msg = f.env.followups[0].msg
  assert.match(msg.content[0].text, /Discovery request/)
  assert.doesNotMatch(msg.content[0].text, /id: machine/)
  const n = f.env.startTurn(main, msg)
  f.env.endTurn(main, n, 'completed')
  await p
})

test('时间保护在轮次遥测中与调用数保护分开统计', async t => {
  const turns = []
  const { rt, f, child, chId, clock } = await setup(t, { telemetry: { turn: row => turns.push(row) } })
  const p = rt.wakeChannel(chId, wakeInput)
  await waitFor(() => f.env.followups.length)
  const n = f.env.startTurn(child, f.env.followups[0].msg)
  clock.offset += 2 * 3600_000
  f.env.call(child, n)
  f.env.endTurn(child, n, 'aborted')
  assert.equal((await p).stopped, 'guard')
  assert.equal(turns[0].guard, 'time')
})

test('the configuration turn is not cut by the daily cap; the runaway guard applies; queued channel reports go with it', async (t) => {
  const turns = []
  const { store, rt, f, main } = await setup(t, { config: { budgetUnits: 1, guardCalls: 3 }, telemetry: { turn: row => turns.push(row) } })
  let sent = false
  const relays = [{ id: 'r1', channelId: 'c', name: 'Mail', at: Date.now(), text: 'queued report', error: null, origin: 'user' }]
  const p = rt.deliverToMain({ source: 'discovery', reports: [], feedback: [], wakeContext: ctxOf(store), remainingBudget: 0, firstDiscovery: true, kickoff: { mode: 'init', channels: [], relays }, onSent: () => { sent = true } })
  await waitFor(() => f.env.followups.length)
  assert.equal(sent, true)
  const text = f.env.followups[0].msg.content[0].text
  assert.match(text, /the plugin has no channels yet/)
  assert.match(text, /Write a script for the built-in channel \(id: machine\)/)
  assert.match(text, /queued report/)
  const n = f.env.startTurn(main, f.env.followups[0].msg)
  assert.equal(rt.currentTurnSourceForTest(), 'discovery')
  f.env.call(main, n)
  f.env.call(main, n)
  f.env.call(main, n)
  assert.ok(f.env.cancels.includes('s_main'), 'the runaway guard still stops it')
  f.env.endTurn(main, n, 'aborted')
  assert.equal((await p).calls, 3)
  assert.equal(turns[0].guard, 'calls')
})

// ---------------------------------------------------------------------------
// review fixes (revision 4)

test('a conversation whose state cannot be checked, or that does not come up, is retried later and never replaced', async (t) => {
  const { store, rt, f, chId } = await setup(t)
  const statOrig = f.services.sessionPersistence.stat
  f.services.sessionPersistence.stat = async () => { throw new Error('io') }
  await assert.rejects(rt.ensureChannelSession(chId), (e) => e.code === 'retry')
  f.services.sessionPersistence.stat = statOrig
  f.env.live.delete('s_ch')
  f.services.sessionController.resolveAgent = async () => ({ error: new Error('busy disk') })
  await assert.rejects(rt.ensureChannelSession(chId), (e) => e.code === 'retry')
  assert.equal(store.getChannel(chId).sessionId, 's_ch')
  assert.equal(f.env.created.length, 0, 'no replacement conversation')
})

test('a new conversation whose record cannot be written is archived', async (t) => {
  const { store, rt, f } = await setup(t)
  const ch = (await ops.createChannelOp(store, { body: { name: 'N' } })).channel
  const orig = store.transact.bind(store)
  store.transact = (body, opts) => (opts?.silent ? Promise.reject(new Error('disk full')) : orig(body, opts))
  await assert.rejects(rt.ensureChannelSession(ch.id), /disk full/)
  store.transact = orig
  assert.equal(f.env.created.length, 1)
  assert.ok(f.env.archived.includes(f.env.created[0].sid), 'the unrecorded conversation is archived')
})

test('deletion stops when the conversation cannot be archived; nothing is deleted', async (t) => {
  const { store, rt, f, chId, dir } = await setup(t)
  await mkdir(join(dir, 'workspace', 'channels', chId, 'scripts'), { recursive: true })
  f.services.workspaceRegistry.archiveSession = async () => { throw new Error('locked') }
  const res = await rt.deleteChannel(chId)
  assert.equal(res.ok, false)
  assert.equal(res.code, 'archive-failed')
  assert.equal(store.getChannel(chId).deleted, false)
  await stat(join(dir, 'workspace', 'channels', chId, 'scripts'))
})

test('超长报告截断后持久化；主对话忙时不注入、不出队', async (t) => {
  const env = await setup(t)
  const { store, rt, f, chId, main } = env
  await report(env, chId, 'x'.repeat(20_000))
  await rt.waitForRelays()
  const relays = store.getState().pendingRelays
  assert.match(relays[0].text, /truncated: 4000 more characters; the full text is in the channel conversation/)
  const turn = f.env.startTurn(main, { id: 'u', source: { kind: 'user', rpcId: 'gui' } })
  const res = await rt.deliverToMain({ source: 'report', relays, wakeContext: ctxOf(store) })
  assert.equal(res.stopped, 'busy')
  assert.equal(f.env.steers.length + f.env.injects.length, 0)
  assert.deepEqual(store.getState().pendingRelays, relays)
  f.env.endTurn(main, turn)
})

test('relay: turns the plugin itself cancels (reload, deletion) and guard stops have no final answer', async (t) => {
  const { store, rt, f, child } = await setup(t)
  for (const why of ['plugin stopping', 'channel deleted']) {
    const n = f.env.startTurn(child, { id: `u${why}`, source: { kind: 'user', rpcId: 'gui' } })
    f.env.call(child, n, {}, 'half')
    f.env.endTurn(child, n, 'aborted', { reason: { kind: 'hook', reason: `task-discovery: ${why}` } })
  }
  await tick()
  assert.equal(f.env.steers.length + f.env.injects.length, 0)
  f.env.archived.push('s_main')
  await rt.refreshBinding()
  const n = f.env.startTurn(child, { id: 'g', source: { kind: 'user', rpcId: 'gui' } })
  f.env.endTurn(child, n, 'aborted', { reason: { kind: 'hook', reason: 'task-discovery: runaway guard' } })
  await rt.waitForRelays()
  assert.deepEqual(store.getState().pendingRelays, [])
})

test('relay: a channel switched off midway does not relay partial text; the wake is not a failure', async (t) => {
  const { store, rt, f, child, chId } = await setup(t)
  const p = rt.wakeChannel(chId, wakeInput)
  await waitFor(() => f.env.followups.length)
  const n = f.env.startTurn(child, f.env.followups[0].msg)
  f.env.call(child, n, {}, 'first part')
  await ops.updateChannelOp(store, { id: chId, body: { enabled: false }, actor: 'ui' })
  f.env.endTurn(child, n, 'blocked')
  const r = await p
  assert.equal(r.ok, true)
  await rt.waitForRelays()
  assert.deepEqual(store.getState().pendingRelays, [])
})

test('ask: a question that outlives the wait is relayed when it ends; a stop during an ask is not relayed', async (t) => {
  const { rt, f, child, chId } = await setup(t)
  const p = rt.askChannel(chId, 'q?')
  await waitFor(() => f.env.followups.length)
  const n = f.env.startTurn(child, f.env.followups[0].msg)
  f.env.call(child, n, {}, 'answer')
  f.env.endTurn(child, n, 'aborted', { reason: { kind: 'hook', reason: 'task-discovery: plugin stopping' } })
  await p
  await tick()
  assert.equal(f.env.steers.length, 0)
})

test('script moves and deletions take the channel lock (both channels, fixed order)', async (t) => {
  const { store, rt, chId } = await setup(t)
  const other = (await ops.createChannelOp(store, { body: { name: 'U' } })).channel
  const order = []
  rt.setChannelLock(async (id, fn) => { order.push(id); return fn() })
  await rt.moveScripts({ from: other.id, to: chId, scriptIds: [] }).catch(() => {})
  assert.deepEqual(order, [chId, other.id].sort())
  order.length = 0
  await rt.deleteChannel(other.id)
  assert.deepEqual(order, [other.id])
})

test('automatic compaction of a channel conversation is metered (not in the user\'s own turn)', async (t) => {
  const { store, f, child } = await setup(t)
  f.env.emit(child.session, 'compaction/summary', { usage: { inputTokens: 10, outputTokens: 2 } })
  await tick()
  assert.equal(calls(store), 1)
  const n = f.env.startTurn(child, { id: 'u', source: { kind: 'user', rpcId: 'gui' } })
  f.env.emit(child.session, 'compaction/summary', { usage: { inputTokens: 10, outputTokens: 2 } })
  f.env.endTurn(child, n)
  await tick()
  assert.equal(calls(store), 1)
})

test('真人在场：普通会话和主对话均计入，非本人、插件和会话更新时间均不计入', async (t) => {
  const { store, f, main } = await setup(t)
  const ordinary = f.env.agent('ordinary')
  ordinary.session.updatedAt = Date.now()
  const reset = () => store.transact(tx => { tx.state.lastUserSeenAt = 1 })
  await reset()
  for (const source of [{ kind: 'user', principal: 'other' }, { kind: 'task-discovery' }, { kind: 'schedule' }]) {
    f.env.emit(ordinary.session, 'user/message', { source })
  }
  await store.transact(() => {})
  assert.equal(store.getState().lastUserSeenAt, 1)
  for (const [agent, kind] of [[ordinary, 'user'], [main, 'retry']]) {
    await reset()
    f.env.emit(agent.session, 'user/message', { source: { kind } })
    await store.transact(() => {})
    assert.ok(store.getState().lastUserSeenAt > 1)
  }
})

test('a reminder delivered by the DSH schedule opens an unattended main turn: metered, guarded, approval never and restored, logged as schedule', async (t) => {
  const { store, rt, f, main } = await setup(t)
  await store.transact(tx => { tx.state.lastUserSeenAt = 1 })
  const reminder = { id: 'sch1', source: { kind: 'schedule' }, content: [{ type: 'text', text: 'Deadline check' }] }
  const n = f.env.startTurn(main, reminder)
  await f.env.preStep(main, [reminder], n)
  assert.equal(f.env.approval.get('s_main'), 'never')
  assert.equal(rt.currentTurnSourceForTest(), 'schedule')
  assert.equal(store.getState().lastUserSeenAt, 1)
  f.env.call(main, n)
  f.env.endTurn(main, n)
  await waitFor(() => !store.getState().approvalRestore)
  assert.equal(f.env.approval.get('s_main'), 'ask')
  await tick()
  assert.equal(calls(store), 1)
})

test('tools only the main conversation has are never offered to channels', () => {
  for (const n of ['td_event_create', 'schedule_create', 'schedule_list']) assert.ok(MAIN_ONLY_TOOL_RE.test(n), n)
  for (const n of ['read', 'email_list', 'mcp__x__schedule_y', 'reschedule_x']) assert.ok(!MAIN_ONLY_TOOL_RE.test(n), n)
})

test('td_channel_ask on a channel without a conversation, or with an archived one, creates one first and asks there', async (t) => {
  const { store, rt, f, chId } = await setup(t)
  const fresh = (await ops.createChannelOp(store, { body: { name: 'N' } })).channel
  const p = rt.askChannel(fresh.id, 'q?')
  await waitFor(() => f.env.followups.length)
  const sid = store.getChannel(fresh.id).sessionId
  assert.ok(sid, 'conversation created')
  assert.equal(f.env.followups[0].id, sid)
  const agent = f.env.live.get(sid)
  const n = f.env.startTurn(agent, f.env.followups[0].msg)
  f.env.call(agent, n, {}, 'answer one')
  f.env.endTurn(agent, n)
  assert.equal((await p).answer, 'answer one')
  f.env.archived.push('s_ch')
  const p2 = rt.askChannel(chId, 'q2?')
  await waitFor(() => f.env.followups.length === 2)
  const sid2 = store.getChannel(chId).sessionId
  assert.notEqual(sid2, 's_ch', 'archived conversation replaced')
  const a2 = f.env.live.get(sid2)
  const n2 = f.env.startTurn(a2, f.env.followups[1].msg)
  f.env.call(a2, n2, {}, 'answer two')
  f.env.endTurn(a2, n2)
  assert.equal((await p2).answer, 'answer two')
})

test('during the configuration turn channel reports go straight in; before it starts they wait for it', async (t) => {
  const { store, rt, f, main, child } = await setup(t)
  await store.transact((tx) => { tx.state.kickoffPending = { mainSessionId: 's_main', mode: 'init', at: Date.now() } })
  const n0 = f.env.startTurn(child, { id: 'u0', source: { kind: 'user', rpcId: 'gui' } })
  f.env.call(child, n0, {}, 'before')
  f.env.endTurn(child, n0)
  await waitFor(() => (store.getState().pendingRelays ?? []).length)
  assert.equal(f.env.steers.length, 0, 'owed but not running: queued for the configuration message')
  await store.transact((tx) => { tx.state.pendingRelays = [] })
  const p = rt.deliverToMain({ source: 'discovery', reports: [], feedback: [], wakeContext: ctxOf(store), remainingBudget: 0, firstDiscovery: true, kickoff: { mode: 'init', channels: [] } })
  await waitFor(() => f.env.followups.length)
  const n = f.env.startTurn(main, f.env.followups[0].msg)
  const n1 = f.env.startTurn(child, { id: 'u1', source: { kind: 'user', rpcId: 'gui' } })
  f.env.call(child, n1, {}, 'during')
  f.env.endTurn(child, n1)
  await waitFor(() => f.env.steers.length)
  assert.match(steerText(f), /during/, 'steered into the running configuration turn')
  f.env.endTurn(main, n)
  await p
})

test('the main conversation and every channel conversation carry the state guard: mail is read without marking it read, nothing is sent or flagged', async (t) => {
  const { f, main, child } = await setup(t)
  // agent/created assembles both: the main conversation (armed on the plugin's first message) and a channel conversation.
  f.env.createdEvent(main)
  f.env.createdEvent(child)
  await tick()
  for (const agent of [main, child]) {
    assert.ok(agent.guards.length >= 1, `${agent.id} guarded`)
    const g = agent.guards[0]
    assert.ok(g({ name: 'email_send', arguments: {} }))
    assert.ok(g({ name: 'email_read', arguments: { uid: 1, markRead: false }, definition: { parameters: { properties: { markRead: {} } } } }) === undefined)
    assert.ok(g({ name: 'email_read', arguments: { uid: 1 }, definition: { parameters: { properties: { markRead: {} } } } }))
    assert.ok(g({ name: 'email_read', arguments: { uid: 1, markRead: false }, definition: { parameters: { properties: {} } } }), 'older mail plugin: refused')
  }
})

test('a blocked-script notice reaches the main conversation like a channel report, marked as a plugin notice', async (t) => {
  const env = await setup(t)
  const { rt, f, store } = env
  const ch = (await ops.createChannelOp(store, { body: { name: 'B站' } })).channel
  await rt.notifyScriptBlocked({ channelId: ch.id, scriptId: 'unread', error: 'execFileSync "bili feed replies" — not on the command allowlist.' })
  assert.equal(f.env.steers.length, 0)
  const text = await deliverSnapshot(env)
  assert.match(text, /<script-blocked channel="[^"]+" name="B站"/)
  assert.match(text, /Script "unread" of this channel was stopped: execFileSync "bili feed replies"/)
  assert.match(text, /td_cli_allow/)
})

test('binding: a new main conversation is pinned once; channel conversations are not; a failed pin only warns', async (t) => {
  const { store, rt, f } = await setup(t, { bind: false })
  const pinned = []
  f.services.workspaceRegistry.pinSession = async (id) => { pinned.push(id) }
  const ch = (await ops.createChannelOp(store, { body: { name: 'N' } })).channel
  const { sessionId } = await rt.createMain()
  assert.deepEqual(pinned, [sessionId], 'only the main conversation')
  assert.ok(store.getChannel(ch.id).sessionId, 'its channel got a conversation, unpinned')
  f.env.archived.push(sessionId)
  f.services.workspaceRegistry.pinSession = async () => { throw new Error('registry locked') }
  const again = await rt.createMain()
  assert.notEqual(again.sessionId, sessionId, 'recreating still works when pinning fails')
  assert.equal(store.getState().mainSessionId, again.sessionId)
})

test('自动压缩只看消息和扣除固定提示、工具后的空间；投影不可用时回退', async t => {
  const { rt, f, store, main } = await setup(t)
  await ops.patchStateRuntimeOp(store, { mainLastActivityAt: Date.now() - 52 * 60000 })
  f.services.tokenMeter = { contextPressure: () => ({ pressureTokens: 85000, contextWindow: 100000 }) }
  let messageTokens = 2000
  f.services.sessionProjections = { getProjections: (session, keys) => {
    assert.equal(session, main.session)
    assert.deepEqual(keys, ['contextBreakdown'])
    return { values: { contextBreakdown: { systemTokens: 30000, toolsTokens: 30000, messageTokens } } }
  } }
  const idle = () => rt.compactMainIfDue(main, { idleCheck: true })
  assert.equal((await idle()).reason, 'too-small')
  messageTokens = 15999
  assert.equal((await idle()).reason, 'below-ratio')
  f.services.agentPresets.serviceFor = () => ({ compactNow: async () => ({ ok: true }) })
  messageTokens++
  assert.equal((await idle()).compacted, true)
  await ops.patchStateRuntimeOp(store, { mainLastCompactedAt: null })
  f.services.sessionProjections.getProjections = () => { throw new Error('unavailable') }
  assert.equal((await idle()).compacted, true)
})

test('空闲压缩超额每天一次，跳过不耗机会，日志和用量只记一次', async t => {
  const { rt, f, store, main, clock } = await setup(t, { config: { budgetUnits: 1 } })
  const idle = () => rt.compactMainIfDue(main, { idleCheck: true })
  const rows = () => store.listLog().items.filter(e => e.target === 'compaction')
  const ago = () => ops.patchStateRuntimeOp(store, { mainLastActivityAt: Date.now() + clock.offset - 3600000 })
  let tokens = 7000, runs = 0
  f.services.tokenMeter = { contextPressure: () => ({ pressureTokens: tokens, contextWindow: 100000 }), measure: () => ({ totalTokens: 15000 }) }
  f.services.agentPresets.serviceFor = () => ({ compactNow: async () => {
    runs++
    f.env.emit(main.session, 'compaction/start', {})
    f.env.emit(main.session, 'compaction/summary', { usage: { inputTokens: 3, outputTokens: 1, cacheReadTokens: 5 } })
    f.env.emit(main.session, 'compaction/end', {})
    return { ok: true }
  } })
  const noon = new Date(2026, 11, 30, 12).getTime() - Date.now()
  clock.offset = noon
  await store.transact(tx => { tx.state.usage['2026-12-30'] = { calls: 1, inputTokens: 1, outputTokens: 0, cacheReadTokens: 0 } })
  await ago(); await idle(); await idle()
  assert.equal(rows().length, 1); assert.equal(rows()[0].compaction.reason, 'too-small')
  tokens = 39000; await idle(); assert.equal(store.getState().lastCompaction.reason, 'below-ratio')
  tokens = 40000; assert.equal((await rt.compactMainIfDue(main)).reason, 'daily-limit')
  assert.equal(store.getState().extraCompactionDay, null)
  await Promise.all([idle(), idle()])
  assert.equal(runs, 1); assert.equal(calls(store), 2)
  assert.equal(store.getState().usage['2026-12-30'].sources.compaction.used, 8.25)
  assert.equal(rows().filter(e => e.action === 'success').length, 1)
  const row = store.getState().lastCompaction
  assert.deepEqual(row, { at: store.getState().mainLastCompactedAt, source: 'auto', target: 'main', status: 'success', beforeTokens: 40000, afterTokens: 15000, error: null, reason: null })
  assert.deepEqual(rows()[0].compaction, row)
  await idle(); assert.deepEqual(store.getState().lastCompaction, row)
  assert.equal(store.getState().extraCompactionDay, '2026-12-30')
  await ops.patchStateRuntimeOp(store, { mainLastActivityAt: row.at + 1 })
  clock.offset = noon + 3600000
  assert.equal((await idle()).reason, 'daily-limit'); assert.equal(runs, 1)
  clock.offset = noon + 86400000
  await ago(); await idle(); assert.equal(calls(store), 3)
  assert.equal(store.getState().extraCompactionDay, '2026-12-30')
  clock.offset += 7200000
  await ago()
  f.services.agentPresets.serviceFor = () => ({ compactNow: async () => { runs++; throw new Error('timeout') } })
  assert.equal((await idle()).reason, 'timeout')
  assert.equal(store.getState().lastCompaction.status, 'failed')
  assert.equal(store.getState().extraCompactionDay, '2026-12-31')
  assert.equal((await idle()).reason, 'daily-limit')
  assert.equal(runs, 3); assert.equal(calls(store), 4)
})

test('宿主压缩记录渠道和主会话，命令标为手动；失败只保留短错误，不更新成功时间', async t => {
  const { rt, f, store, main, child, chId } = await setup(t)
  f.services.tokenMeter = { contextPressure: () => ({ pressureTokens: 55000 }), measure: () => ({ totalTokens: 18000 }) }
  f.env.emit(child.session, 'compaction/start', {})
  f.env.emit(child.session, 'compaction/end', {})
  await waitFor(() => store.getState().lastCompaction)
  const row = store.getState().lastCompaction
  assert.deepEqual(row, { at: row.at, source: 'host', target: chId, status: 'success', beforeTokens: 55000, afterTokens: 18000, error: null, reason: null })
  assert.equal(store.getState().mainLastCompactedAt, null)
  f.env.emit(main.session, 'compaction/start', { sourceCommandId: 'cmd' })
  f.env.emit(main.session, 'compaction/end', { sourceCommandId: 'cmd' })
  await waitFor(() => store.getState().mainLastCompactedAt)
  const at = store.getState().mainLastCompactedAt
  assert.equal(store.getState().lastCompaction.source, 'manual')
  f.env.emit(main.session, 'compaction/end', { error: 'failed\nstack' })
  await waitFor(() => store.getState().lastCompaction.status === 'failed')
  assert.equal(store.getState().lastCompaction.error, 'failed')
  f.services.agentPresets.serviceFor = () => ({ compactNow: async () => { throw new Error('x'.repeat(200)) } })
  assert.equal((await rt.compact('main')).ok, false)
  assert.equal(store.getState().lastCompaction.error.length, 160)
  assert.equal(store.getState().lastCompaction.source, 'manual')
  assert.equal(store.getState().mainLastCompactedAt, at)
  f.services.agentPresets.serviceFor = () => ({ compactNow: async () => null })
  await rt.compact('main'); assert.equal(store.getState().lastCompaction.reason, 'no-range')
  assert.equal(calls(store), 0)
})

test('报告到达和主轮本身不主动压缩；段前显式检查仍可压缩', async (t) => {
  const env = await setup(t)
  const { rt, f, store, chId, main } = env
  const order = []
  f.services.tokenMeter = { contextPressure: () => ({ pressureTokens: 60_000, contextWindow: 100_000 }) }
  f.services.agentPresets.serviceFor = () => ({ compactNow: async () => { order.push('compact'); return { ok: true } } })
  await ops.patchStateRuntimeOp(store, { mainLastActivityAt: Date.now() - 3 * 3600_000, mainLastCompactedAt: null })
  await report(env, chId, 'first')
  await rt.waitForRelays()
  assert.deepEqual(order, [])
  assert.equal((await rt.compactMainIfDue(main)).compacted, true)
  assert.ok(store.getState().mainLastCompactedAt)
  await ops.patchStateRuntimeOp(store, { mainLastActivityAt: Date.now() - 2 * 3600_000, mainLastCompactedAt: Date.now() - 3 * 3600_000 })
  await deliverSnapshot(env)
  assert.deepEqual(order, ['compact'])
})

test('start: missing DSH modules or services are checked once and reported; nothing is armed', async (t) => {
  const store = createStore({ backend: createMemoryBackend({ config: { mainModel: MODEL, channelModel: MODEL } }) })
  await store.load()
  await ops.patchStateRuntimeOp(store, { mainSessionId: 's_main', mainWorkspaceId: 'w' })
  const f = fakeDsh()
  const main = f.env.agent('s_main')
  delete f.services.workingDirectory
  const { createUserMessage: _drop, ...modules } = f.dshModules
  const rt = createAgentRuntime({ ctx: f.ctx, store, config: createConfigService({ backend: storeConfigBackend(store) }), logger: {}, dataDir: '/tmp/td-rt-missing', dshModules: modules })
  t.after(() => rt.stop())
  await rt.start()
  const p = rt.problems().find((x) => x.code === 'preset-failed')
  assert.match(p?.message ?? '', /createUserMessage/)
  assert.match(p?.message ?? '', /service workingDirectory/)
  assert.equal(rt.facts().presetFailed, true)
  assert.equal(main.guards.length, 0, 'the main agent was not armed')
  assert.equal(rt.mainStatus().live, false)
})

test('sources context: registered once for every conversation, empty in the plugin\'s own conversations', async (t) => {
  const { store, f, chId } = await setup(t)
  await ops.updateChannelOp(store, { id: chId, body: { howToUse: 'tickets: `tk list`' } })
  const reg = (f.env.globalContexts ?? []).filter((c) => c.name === 'task-discovery:sources')
  assert.equal(reg.length, 1)
  assert.equal(reg[0].required, true)
  const text = reg[0].text
  assert.match(text({ session: { id: 's_other' } }), /- T: tickets: `tk list`/)
  assert.match(text({}), /- T: tickets/)
  for (const own of ['s_main', 's_ch', 's_conv']) assert.equal(text({ session: { id: own } }), '', own)
})

test('start: services that come up after the plugin are waited for, then the runtime starts', async (t) => {
  const store = createStore({ backend: createMemoryBackend({ config: { mainModel: MODEL, channelModel: MODEL } }) })
  await store.load()
  await ops.patchStateRuntimeOp(store, { mainSessionId: 's_main', mainWorkspaceId: 'w' })
  const f = fakeDsh()
  f.env.agent('s_main')
  const late = f.services.sessionController
  delete f.services.sessionController
  const rt = createAgentRuntime({ ctx: f.ctx, store, config: createConfigService({ backend: storeConfigBackend(store) }), logger: {}, dataDir: '/tmp/td-rt-late', dshModules: f.dshModules })
  t.after(() => rt.stop())
  await rt.start()
  assert.match(rt.problems().find((x) => x.code === 'preset-failed')?.message ?? '', /service sessionController/)
  f.env.fire('internal/service', 'other')
  assert.ok(rt.problems().some((x) => x.code === 'preset-failed'), 'still waiting while it is missing')
  f.services.sessionController = late
  f.env.fire('internal/service', 'sessionController')
  await waitFor(() => !rt.problems().some((x) => x.code === 'preset-failed'))
  assert.equal(rt.problems().some((x) => x.code === 'preset-failed'), false)
})

// ---------------------------------------------------------------------------
// leads and the review wake (CONTRACT §23)

test('工作区新增对话只随已有唤醒核对，未修改时翻倍，改类型或说明时重置', async t => {
  let count = 40
  const listWorkspaces = () => ['w', 'manual', 'internal'].map(id => ({ id, title: id, internal: id === 'internal', sessionCount: count }))
  const { store, rt, f } = await setup(t, { listWorkspaces })
  const sync = () => ops.syncWorkspacesOp(store, { workspaces: listWorkspaces(), internalIds: ['internal'] })
  const state = () => store.getState().lists.workspaces.w.recheck
  await sync()
  await ops.updateWorkspaceOp(store, { id: 'manual', patch: { type: 'general' }, actor: 'ui' })
  assert.deepEqual(state(), { base: 40, step: 2 })
  const conv = f.env.live.get('s_conv')
  const wake = async (n, expected, patch) => {
    count = n
    const before = f.env.followups.length
    await sync()
    await tick()
    assert.equal(f.env.followups.length, before)
    const result = rt.wakeChannel('conversation', wakeInput)
    await waitFor(() => f.env.followups.length > before)
    const { msg } = f.env.followups[before]
    const turn = f.env.startTurn(conv, msg)
    if (patch) await conv.registered.find(x => x.name === 'td_workspace_set').execute({ id: 'w', ...patch })
    f.env.endTurn(conv, turn)
    assert.ok((await result).ok)
    assert.deepEqual(msg.content[0].text.split('\n').filter(l => l.startsWith('Workspace ')), expected ? [`Workspace "w" (w) has ${expected} new conversations since its last review.`] : [])
    assert.equal(f.env.followups.length, before + 1)
  }
  await wake(41, 0)
  await wake(42, 2)
  assert.deepEqual(state(), { base: 42, step: 4 })
  await wake(45, 0)
  await wake(47, 5, { type: 'general' })
  assert.deepEqual(state(), { base: 47, step: 8 })
  await wake(55, 8, { type: 'dedicated' })
  assert.deepEqual(state(), { base: 55, step: 2 })
  await wake(57, 2)
  await wake(61, 4, { description: '项目' })
  assert.deepEqual(state(), { base: 61, step: 2 })
})

test('只有内置对话渠道能维护工作区，手动类型和内部工作区受保护', async t => {
  const { store, f, child } = await setup(t, { listWorkspaces: () => [{ id: 'w' }, { id: 'internal', internal: true }] })
  const conv = f.env.live.get('s_conv')
  for (const other of [child, f.env.live.get('s_machine')]) {
    assert.ok(!other.registered.some(x => x.name.startsWith('td_workspace_')))
  }
  const list = () => conv.registered.find(x => x.name === 'td_workspace_list').execute({}).then(JSON.parse)
  const set = args => conv.registered.find(x => x.name === 'td_workspace_set').execute(args)
  assert.equal((await list())[0].classified, false)
  await set({ id: 'w', type: 'general' })
  await set({ id: 'w', type: 'dedicated', description: '项目' })
  const [ws, internal] = await list()
  assert.deepEqual([ws.type, ws.description, ws.setBy, internal.type], ['dedicated', '项目', 'channel', 'excluded'])
  await assert.rejects(set({ id: 'internal', type: 'general' }), /internal-workspace/)
  await ops.updateWorkspaceOp(store, { actor: 'ui', id: 'w', patch: { type: 'general' } })
  await set({ id: 'w', description: '综合' })
  await assert.rejects(set({ id: 'w', type: 'dedicated' }), /Only the user/)
  assert.equal((await list())[0].setBy, 'user')
})

test('缺口工具仅在主对话和内置对话渠道注册，后者不能写卡片', async (t) => {
  const { store, f, main, child } = await setup(t)
  const conv = f.env.live.get('s_conv')
  const names = agent => [...agent.registered.map(x => x.name), ...(f.env.mainRegistry.sets.get(agent.id) ?? [])].filter(n => n.startsWith('td_gap_'))
  assert.deepEqual(names(main), ['td_gap_list', 'td_gap_note', 'td_gap_set'])
  assert.deepEqual(names(conv), ['td_gap_list', 'td_gap_note'])
  assert.deepEqual(names(f.env.live.get('s_machine')), [])
  assert.deepEqual(names(child), [])
  const descendant = f.env.agent('descendant', { parent: conv.id })
  f.env.createdEvent(descendant)
  await tick()
  assert.deepEqual(names(descendant), [])
  const note = conv.registered.find(x => x.name === 'td_gap_note')
  const { id } = JSON.parse(await note.execute({ what: '资料库', sessionId: 'original', note: '本机无法读取' }))
  assert.equal(store.getGap(id).sightings[0].sessionId, 'original')
  assert.ok(main.restricted.length === 0)
})

test('leads: every channel conversation has td_lead_add; its leads come from that channel', async (t) => {
  const { store, f, child, chId } = await setup(t)
  const tool = child.registered.find((x) => x.name === 'td_lead_add')
  assert.ok(tool)
  assert.ok(f.env.live.get('s_conv').registered.some((x) => x.name === 'td_lead_add'))
  assert.ok(child.restricted.every((r) => !(r.allow ?? []).includes('td_lead_add')), 'its own tool, outside the whitelist')
  const out = JSON.parse(await tool.execute({ question: 'Does the new figure in the report match the shared sheet?', where: 'report.pdf; sheet "budget 2027"', notBefore: '2026-12-20' }))
  assert.equal(out.added, true)
  const lead = store.getLead(out.id)
  assert.deepEqual([lead.from, lead.status, lead.where, lead.notBefore], [{ kind: 'channel', channelId: chId }, 'open', 'report.pdf; sheet "budget 2027"', '2026-12-20'])
  await assert.rejects(tool.execute({ question: '' }), /invalid-input/)
})

test('no investigation machinery: no runtime entry, no td_investigate, no budget context in the main conversation', async (t) => {
  const { rt, main } = await setup(t)
  assert.equal(rt.investigate, undefined)
  assert.equal(rt.investigationRunning, undefined)
  assert.ok(!main.registered?.some?.((x) => x.name === 'td_investigate'))
  const contexts = (main.contexts ?? []).map((c) => c.name)
  assert.ok(contexts.includes('task-discovery:notes'), 'the main conversation is armed')
  assert.ok(!contexts.includes('task-discovery:budget'), 'the remaining budget is not shown')
})

test('the review is its own main wake message, with leads, channels and feedback numbers', async (t) => {
  const turns = []
  const { store, rt, f, main } = await setup(t, { telemetry: { turn: row => turns.push(row) } })
  const review = {
    leads: [{ id: 'ld_1', question: 'Is the date still right?', notBefore: null, createdAt: Date.now() - 86_400_000 }],
    channels: store.listChannels(),
    kindStats: { reminder: { shown: 1, clicked: 0, skipped: 0, notInterested: 0 }, discovery: { shown: 0, clicked: 0, skipped: 0, notInterested: 0 } },
    kindStatsDays: 14,
  }
  const wakeContext = { ...ctxOf(store), classificationStats: 'By trigger, last 14 days: incoming: shown 1', feedback: [
    { at: Date.now(), kind: 'clicked', eventId: 'x', sentOnly: true, sent: true },
    { at: Date.now(), kind: 'skipped', eventId: 'y', reason: 'not-interested', downReason: 'done', linkOpenedAt: Date.now() - 3_600_000 },
  ] }
  const checkFeedback = text => {
    assert.equal(text.split(wakeContext.classificationStats).length, 2)
    assert.equal(text.split('User feedback (2):').length, 2)
    assert.equal(text.split('x: sent').length, 2)
    assert.match(text, /not-interested y linkOpenedAt="[^"]+" \(1h ago\) reason=done/)
    assert.match(text, /Open leads \(1\):\n- ld_1/)
  }
  const p = rt.deliverToMain({ source: 'review', review, wakeContext })
  await waitFor(() => f.env.followups.length)
  const text = f.env.followups[0].msg.content[0].text
  assert.match(text, /Plugin wake \(review\)/)
  checkFeedback(text)
  assert.match(text, /ld_1 question="Is the date still right\?" added 1d ago/)
  assert.match(text, /Channels \(/)
  assert.match(text, /- reminder: shown 1/)
  assert.doesNotMatch(text, /td_investigate|budget/i)
  const n = f.env.startTurn(main, f.env.followups[0].msg)
  assert.equal(rt.currentTurnSourceForTest(), 'review')
  f.env.emit(main.session, 'assistant/message', { turn: n, message: { content: ['td_channel_ask', 'read', 'td_channel_ask'].map(name => ({ type: 'tool-call', name })) } })
  f.env.endTurn(main, n)
  assert.equal((await p).ok, true)
  assert.equal(turns[0].reviewAsks, 2)
  assert.equal(turns[0].tools, 3)
  for (const catchUp of [null, { since: Date.now() - 86400000, reports: [], active: [], closed: [] }]) {
    const before = f.env.followups.length
    const next = rt.deliverToMain({ source: 'review', review: { ...review, opening: true, catchUp }, wakeContext })
    await waitFor(() => f.env.followups.length > before)
    checkFeedback(f.env.followups[before].msg.content[0].text)
    f.env.endTurn(main, f.env.startTurn(main, f.env.followups[before].msg))
    assert.equal((await next).ok, true)
  }
  assert.deepEqual(turns.map(r => r.reason), ['regular', 'opening', 'catch_up'])
})
