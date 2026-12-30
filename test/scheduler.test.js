import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createLimiter, createScheduler, runPool, removeDelivered } from '../host/scheduler.js'
import { createStore, createMemoryBackend } from '../host/store.js'
import { createConfigService, storeConfigBackend } from '../host/config.js'
import * as ops from '../host/ops.js'
import { localDateKey } from '../host/core/budget.js'
import { renderReviewWakeMessage } from '../host/prompts.js'

const T0 = Date.UTC(2026, 11, 4, 10)
const MIN = 60_000
const HOUR = 60 * MIN
const MODEL = { provider: 'p', model: 'm' }
const tick = () => new Promise((r) => setImmediate(r))

function fakeAgents(over = {}) {
  const a = {
    calls: { wake: [], deliver: [], compact: [] },
    main: { exists: true, live: true, idle: true, lastUserMessageAt: null },
    channel: {},
    wakeResult: () => ({ ok: true, calls: 1, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, durationMs: 1, stopped: null }),
    deliverResult: () => ({ ok: true, calls: 1, stopped: null }),
    tokens: {},
    problems: () => [],
    isModelAvailable: () => true,
    mainBinding: () => ({ sessionId: 's', state: 'ok' }),
    mainStatus: () => a.main,
    channelStatus: (id) => a.channel[id] ?? { sessionId: null, live: false, idle: true },
    channelSessionState: () => 'ok',
    async flushPendingRelays() {},
    beginRelayBatch() {},
    async endRelayBatch() {},
    async notifyScriptBlocked() {},
    async wakeChannel(id, input) {
      a.calls.wake.push({ id, input })
      return a.wakeResult(id, input)
    },
    async deliverToMain(input) {
      a.calls.deliver.push(input)
      return a.deliverResult(input)
    },
    windows: {},
    loadFails: false,
    async ensureMainLive() {
      if (a.loadFails) throw new Error('cannot resume')
      a.main.live = true
      return { id: 'main' }
    },
    // Same decision as the runtime (agents.compactMainIfDue), over the fake state;
    // like the runtime, a call while one runs waits for it and does not compact again.
    async compactMainIfDue() {
      if (a.compacting) {
        await a.compacting
        return { compacted: false, reason: 'in-progress' }
      }
      a.compacting = a.decideAndCompact().finally(() => { a.compacting = null })
      return a.compacting
    },
    compacting: null,
    async decideAndCompact() {
      const { compactionDecision } = await import('../host/core/due.js')
      const st = a.store.getState()
      const c = a.cfg.get()
      const d = compactionDecision({ inMemory: a.main.live, idle: a.main.idle, lastActivityAt: st.mainLastActivityAt, lastCompactedAt: st.mainLastCompactedAt, contextTokens: a.tokens.main ?? null, contextWindow: a.windows.main ?? null, idleCompactMin: c.idleCompactMin, compactMinTokens: c.compactMinTokens, compactMinPercent: c.compactMinPercent, now: a.now() })
      a.decisions.push(d)
      if (!d.due) return { compacted: false, reason: d.reason }
      a.calls.compact.push('main')
      await a.store.transact((tx) => { tx.state.mainLastCompactedAt = a.now() }, { silent: true })
      return { compacted: true, reason: null }
    },
    decisions: [],
    ...over,
  }
  return a
}

function fakeRunner() {
  const r = {
    ok: true,
    calls: [],
    inFlight: 0,
    maxInFlight: 0,
    perChannelInFlight: new Map(),
    perChannelMax: 0,
    behaviour: () => ({ exitCode: 0, stdout: '{"items":[]}' }),
    delay: 0,
    async available() { return r.ok },
    async run(spec) {
      r.calls.push(spec)
      const ch = spec.cwd
      r.inFlight++
      r.maxInFlight = Math.max(r.maxInFlight, r.inFlight)
      r.perChannelInFlight.set(ch, (r.perChannelInFlight.get(ch) ?? 0) + 1)
      r.perChannelMax = Math.max(r.perChannelMax, r.perChannelInFlight.get(ch))
      try {
        if (r.delay) {
          await new Promise((resolve) => {
            const h = setTimeout(resolve, r.delay)
            spec.signal?.addEventListener('abort', () => { clearTimeout(h); resolve() }, { once: true })
          })
        }
        if (spec.signal?.aborted) return { ok: false, exitCode: null, stdout: '', stderr: '', truncated: false, timedOut: false, aborted: true, durationMs: 1 }
        const b = await r.behaviour(spec)
        return { ok: b.exitCode === 0, exitCode: b.exitCode ?? 0, signal: null, stdout: b.stdout ?? '', stderr: b.stderr ?? '', truncated: Boolean(b.truncated), timedOut: Boolean(b.timedOut), aborted: false, durationMs: 1, ...(b.error ? { error: b.error } : {}) }
      } finally {
        r.inFlight--
        r.perChannelInFlight.set(ch, r.perChannelInFlight.get(ch) - 1)
      }
    },
  }
  return r
}

function fakeConversation() {
  const c = {
    items: [],
    detects: 0,
    changedWs: ['w1'],
    async detect() { c.detects++; const out = c.items; c.items = []; return out },
    async anchorStates(anchors) { return Object.fromEntries(anchors.map((a) => [a.externalId, c.closed?.includes(a.externalId) ? 'closed' : 'unknown'])) },
  }
  return c
}

const script = (id, over = {}) => ({ id, argv: ['node', `${id}.js`], mode: 'json', timeoutSec: 60, ...over })

async function setup(t, { config = {}, agents = fakeAgents(), runner = fakeRunner(), conversation = fakeConversation(), state, telemetry } = {}) {
  const clock = { t: T0 }
  const store = createStore({ backend: createMemoryBackend({ config: { mainModel: MODEL, channelModel: MODEL, investigationsPerDay: 0, ...config }, state }), now: () => clock.t })
  await store.load()
  await ops.ensureBuiltinChannelsOp(store)
  await ops.syncWorkspacesOp(store, { workspaces: [{ id: 'w1' }] })
  const cfg = createConfigService({ backend: storeConfigBackend(store) })
  Object.assign(agents, { store, cfg, now: () => clock.t })
  const intervals = []
  const logs = []
  const sched = createScheduler({
    store, config: cfg, agents, runScript: runner, conversation, telemetry,
    logger: { info: (m) => logs.push(m), warn: (m) => logs.push(m), error: (m) => logs.push(m) },
    now: () => clock.t,
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length },
    clearInterval: () => {},
    tz: 0,
    channelDirs: (id) => ({ channelDir: `/ws/channels/${id}`, stateDir: `/ws/channels/${id}/state` }),
    ensureDir: async () => {},
    hostEnv: { GH_TOKEN: 'tok', OTHER: 'x' },
  })
  t.after(() => sched.stop())
  const addChannel = async (body) => (await ops.createChannelOp(store, { body: { name: 'c', ...body } })).channel
  const settle = async () => { for (let i = 0; i < 20; i++) await tick() }
  return { store, cfg, agents, runner, conversation, sched, clock, intervals, logs, addChannel, settle }
}

/** Tick and wait for the jobs it started. */
async function beat(h) {
  await h.sched.tick()
  await h.settle()
  for (let i = 0; i < 200 && h.sched.isRoundRunning(); i++) await new Promise((r) => setTimeout(r, 2))
  await h.settle()
}

test('machine skips first, quiet and resume wakes without findings', async (t) => {
  const h = await setup(t, { config: { quietWakeHours: 2 } })
  assert.equal(h.store.getChannel('machine').enabled, true)
  assert.deepEqual(h.store.getChannel('machine').scripts, [])
  h.agents.channelSessionState = () => 'none'
  for (const hours of [0, 3, 26]) {
    h.clock.t += hours * HOUR
    await beat(h)
    assert.equal(h.store.getState().lastScriptRoundAt, h.clock.t)
    assert.ok(!h.agents.calls.wake.some(w => w.id === 'machine'))
  }
})

test('machine scripts send new sources through a pending wake, never an overview', async (t) => {
  const h = await setup(t)
  h.agents.channelSessionState = () => 'none'
  await ops.updateChannelOp(h.store, { id: 'machine', body: { scripts: [script('probe')] } })
  h.runner.behaviour = () => ({ exitCode: 0, stdout: JSON.stringify({ items: [{ externalId: 'new', text: 'New source' }] }) })
  await beat(h)
  const wake = h.agents.calls.wake.find(w => w.id === 'machine')
  assert.equal(wake.input.reason, 'pending')
  assert.equal(wake.input.pending[0].externalId, 'new')
})

test('createLimiter: lowest priority number first, FIFO for ties and unprioritized jobs, no preemption', async () => {
  const limiter = createLimiter(() => 1)
  const order = []
  let release
  const running = limiter.run(async () => {
    order.push('running')
    await new Promise((resolve) => { release = resolve })
  })
  await tick()
  const add = (name, priority) => limiter.run(async () => order.push(name), priority)
  const jobs = [add('a'), add('b', 8), add('c', 1), add('d'), add('e', 1), add('f', -1)]
  await tick()
  assert.deepEqual(order, ['running'])
  release()
  await Promise.all([running, ...jobs])
  assert.deepEqual(order, ['running', 'f', 'c', 'e', 'b', 'a', 'd'])
})

test('createLimiter: a throwing job releases its slot and the raised limit fills all free slots', async () => {
  let limit = 1
  const limiter = createLimiter(() => limit)
  const failed = limiter.run(() => { throw new Error('boom') })
  const started = []
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const jobs = [1, 2, 3, 4].map((id) => limiter.run(async () => {
    started.push(id)
    await gate
  }))
  limit = 3
  await assert.rejects(failed, /boom/)
  await tick()
  assert.deepEqual(started, [1, 2, 3])
  release()
  await Promise.all(jobs)
  assert.deepEqual(started, [1, 2, 3, 4])
})

test('helpers: runPool limits concurrency and isolates errors; removeDelivered keeps new arrivals', async () => {
  let inFlight = 0
  let max = 0
  const res = await runPool([1, 2, 3, 4, 5], 2, async (n) => {
    inFlight++
    max = Math.max(max, inFlight)
    await tick()
    inFlight--
    if (n === 3) throw new Error('x')
    return n * 2
  })
  assert.equal(max, 2)
  assert.deepEqual(res.map((r) => (r.ok ? r.value : 'err')), [2, 4, 'err', 8, 10])
  assert.deepEqual(await runPool([], 3, async () => 1), [])
  assert.deepEqual(removeDelivered([{ a: 1 }, { a: 1 }, { a: 2 }, { a: 3 }], [{ a: 1 }, { a: 2 }]), [{ a: 1 }, { a: 3 }])
})

test('frozen (unconfigured, main missing), switched off or storage failed: nothing runs', async (t) => {
  for (const config of [{ mainModel: null }, { enabled: false }]) {
    const h = await setup(t, { config })
    await h.addChannel({ scripts: [script('s1')] })
    await beat(h)
    assert.equal(h.runner.calls.length, 0)
    assert.equal(h.store.getState().lastScriptRoundAt, null)
    assert.equal(h.agents.calls.deliver.length, 0)
    assert.deepEqual(await h.sched.runNow(), { started: false, reason: config.enabled === false ? 'disabled' : 'unconfigured' })
  }
  const h = await setup(t)
  h.store.markFailed('bad')
  await beat(h)
  assert.equal(h.runner.calls.length, 0)
  const bad = await setup(t, { agents: fakeAgents({ problems: () => [{ code: 'preset-failed', message: 'x' }] }) })
  await beat(bad)
  assert.equal(bad.agents.calls.deliver.length, 0)
})

test('script round: stdin, env, dirs, progress, pending, anchors, round timestamp', async (t) => {
  const h = await setup(t)
  const ch = await h.addChannel({ scripts: [script('s1')], passEnv: ['GH_TOKEN'], writablePaths: ['/data/x'] })
  const open = await ops.createEventOp(h.store, { input: { title: 'PR 1', prompt: 'p', channelId: ch.id, anchor: { externalId: 'pr1' } }, scope: 'global', config: { listCap: 6 } })
  const closed = await ops.createEventOp(h.store, { input: { title: 'PR 2', prompt: 'p', channelId: ch.id, anchor: { externalId: 'pr2' } }, scope: 'global', config: { listCap: 6 } })
  h.clock.t = T0 + 5 * MIN
  h.runner.behaviour = (spec) => {
    const input = JSON.parse(spec.stdin)
    assert.deepEqual(input.anchors.map((a) => a.externalId).sort(), ['pr1', 'pr2'])
    assert.equal(input.progress, null)
    return { exitCode: 0, stdout: JSON.stringify({ items: [{ externalId: 'i9', text: 'new issue' }], anchors: { pr1: 'open', pr2: 'closed' }, progress: { cursor: 7 } }) }
  }
  h.agents.wakeResult = () => ({ ok: false, stopped: 'busy' }) // keep pending for inspection
  await beat(h)
  assert.equal(h.runner.calls.length, 1)
  const spec = h.runner.calls[0]
  assert.equal(spec.cwd, `/ws/channels/${ch.id}`)
  assert.deepEqual(spec.writableRoots, [`/ws/channels/${ch.id}/state`, '/data/x'])
  assert.deepEqual(spec.env, { GH_TOKEN: 'tok', TD_CHANNEL_ID: ch.id, TD_STATE_DIR: `/ws/channels/${ch.id}/state` })
  assert.equal(spec.timeoutMs, 60_000)
  assert.equal(spec.maxBytes, 256 * 1024)
  const after = h.store.getChannel(ch.id)
  assert.deepEqual(after.scripts[0].progress, { cursor: 7 })
  assert.equal(after.scripts[0].lastRunAt, T0 + 5 * MIN)
  assert.deepEqual(after.pending.map((p) => p.externalId), ['i9'])
  assert.equal(after.failStreak, 0)
  assert.equal(h.store.getEvent(open.event.id).verifiedAt, T0 + 5 * MIN)
  assert.equal(h.store.getEvent(closed.event.id).status, 'invalid')
  assert.equal(h.store.getEvent(closed.event.id).statusReason, 'anchor-closed')
  assert.deepEqual(h.store.getState().lists.global, [open.event.id])
  assert.equal(h.store.getState().lastScriptRoundAt, T0 + 5 * MIN)
  assert.equal(h.conversation.detects, 1, 'conversation probe runs in the same round')
  // not due again until the interval passes
  h.clock.t = h.sched.nextScriptRoundAt() - MIN
  await beat(h)
  assert.equal(h.runner.calls.length, 1)
  h.clock.t += MIN
  await beat(h)
  assert.equal(h.runner.calls.length, 2)
  assert.deepEqual(JSON.parse(h.runner.calls[1].stdin).progress, { cursor: 7 })
})

test('failures do not advance progress and count failStreak; sandbox unavailable marks channels', async (t) => {
  const h = await setup(t, { config: { scriptIntervalMin: 30 } })
  const ch = await h.addChannel({ scripts: [script('s1'), script('s2')] })
  await h.store.transact((tx) => {
    const c = tx.getChannel(ch.id)
    tx.putChannel({ ...c, scripts: c.scripts.map((s) => ({ ...s, progress: { keep: true } })) })
  })
  h.runner.behaviour = (spec) => (spec.argv[1] === 's1.js' ? { exitCode: 2, stderr: 'boom' } : { exitCode: 0, stdout: 'not json' })
  h.agents.wakeResult = () => ({ ok: false, stopped: 'busy' })
  await beat(h)
  let c = h.store.getChannel(ch.id)
  assert.deepEqual(c.scripts.map((s) => s.progress), [{ keep: true }, { keep: true }])
  assert.match(c.scripts[0].lastError, /code 2: boom/)
  assert.match(c.scripts[1].lastError, /not valid JSON/)
  assert.equal(c.failStreak, 1)
  h.clock.t += HOUR
  await beat(h)
  assert.equal(h.store.getChannel(ch.id).failStreak, 2)
  h.runner.behaviour = () => ({ exitCode: 0, stdout: '{}' })
  h.clock.t += HOUR
  await beat(h)
  c = h.store.getChannel(ch.id)
  assert.equal(c.failStreak, 0)
  assert.equal(c.scripts[0].lastError, null)
  // sandbox unavailable: nothing spawned, error recorded
  const calls = h.runner.calls.length
  h.runner.ok = false
  h.clock.t += HOUR
  await beat(h)
  assert.equal(h.runner.calls.length, calls)
  c = h.store.getChannel(ch.id)
  assert.match(c.scripts[0].lastError, /sandbox unavailable/)
  assert.equal(c.failStreak, 1)
  // runner throwing is recorded as a failure, never escapes
  h.runner.ok = true
  h.runner.behaviour = () => { throw new Error('runner exploded') }
  h.clock.t += HOUR
  await beat(h)
  assert.match(h.store.getChannel(ch.id).scripts[0].lastError, /runner exploded/)
})

test('script concurrency and per-channel serial execution', async (t) => {
  const h = await setup(t, { config: { scriptConcurrency: 2 } })
  for (let i = 0; i < 5; i++) await h.addChannel({ name: `c${i}`, scripts: [script('a'), script('b'), script('c')] })
  h.runner.delay = 5
  h.agents.wakeResult = () => ({ ok: false, stopped: 'busy' })
  await h.sched.tick()
  for (let i = 0; i < 200 && h.sched.isRoundRunning(); i++) await new Promise((r) => setTimeout(r, 5))
  assert.equal(h.runner.calls.length, 15)
  assert.equal(h.runner.maxInFlight, 2)
  assert.equal(h.runner.perChannelMax, 1)
})

test('channel wakes: reasons, pending cleanup, failures, busy, concurrency', async (t) => {
  const h = await setup(t, { config: { agentConcurrency: 1, scriptIntervalMin: 30 } })
  const a = await h.addChannel({ name: 'A', scripts: [script('s')] })
  const b = await h.addChannel({ name: 'B' }) // no scripts, never woken -> due after quietWakeHours from createdAt
  h.runner.behaviour = () => ({ exitCode: 0, stdout: JSON.stringify({ items: [{ externalId: 'x', text: 'new' }] }) })
  let inFlight = 0
  let max = 0
  h.agents.wakeChannel = async (id, input) => {
    h.agents.calls.wake.push({ id, input })
    inFlight++
    max = Math.max(max, inFlight)
    await tick()
    inFlight--
    // content arriving during the wake must survive cleanup
    if (id === a.id) await h.store.transact((tx) => { const c = tx.getChannel(a.id); tx.putChannel({ ...c, pending: [...c.pending, { scriptId: 's', at: 1, externalId: 'late', url: null, time: null, text: 'late' }] }) })
    return { ok: true, calls: 1, stopped: null }
  }
  h.clock.t = T0 + 6 * HOUR
  await beat(h)
  // Both channels are due after the probes finish.
  assert.deepEqual(h.agents.calls.wake.map((w) => [w.id, w.input.reason]).sort(), [[a.id, 'pending'], [b.id, 'no-script']].sort())
  assert.equal(max, 1)
  const w = h.agents.calls.wake.find((x) => x.id === a.id).input
  assert.deepEqual(w.pending.map((p) => p.externalId), ['x'])
  assert.ok(!('remainingBudget' in w), 'the budget is not handed to the channel')
  assert.ok(w.signal instanceof AbortSignal)
  assert.deepEqual(h.store.getChannel(a.id).pending.map((p) => p.externalId), ['late'])
  assert.equal(h.store.getChannel(a.id).lastWakeAt, T0 + 6 * HOUR)
  // failure keeps content and counts; busy changes nothing
  h.agents.wakeChannel = async () => ({ ok: false, stopped: 'error', error: 'model down' })
  h.clock.t += HOUR
  await beat(h)
  assert.equal(h.store.getChannel(a.id).failStreak, 1)
  assert.ok(h.store.getChannel(a.id).pending.length >= 1)
  assert.equal(h.store.getChannel(a.id).lastWakeAt, T0 + 7 * HOUR, 'unknown call count still rotates')
  h.agents.wakeChannel = async () => ({ ok: false, stopped: 'busy' })
  h.clock.t += HOUR
  await beat(h)
  assert.equal(h.store.getChannel(a.id).failStreak, 0, 'a clean script round resets it; busy adds nothing')
  assert.equal(h.store.getChannel(a.id).lastWakeAt, T0 + 7 * HOUR, 'busy does not rotate')
  h.agents.wakeChannel = async () => { throw new Error('agent crash') }
  h.clock.t += HOUR
  await beat(h)
  assert.equal(h.store.getChannel(a.id).failStreak, 1, 'a failed wake counts')
  assert.ok(h.logs.some((l) => /agent crash/.test(l)))
  h.agents.wakeChannel = async () => ({ ok: true })
  h.clock.t += HOUR
  await beat(h)
  assert.equal(h.store.getChannel(a.id).failStreak, 0)
})

test('channel wake stopped by the runaway guard counts as delivered and is not repeated every round; an ordinary error is retried', async (t) => {
  const h = await setup(t)
  const guarded = await h.addChannel({ name: 'G', scripts: [script('s')] })
  const failing = await h.addChannel({ name: 'F', scripts: [script('s')] })
  let n = 0
  h.runner.behaviour = () => ({ exitCode: 0, stdout: JSON.stringify({ items: n++ < 2 ? [{ externalId: 'x', text: 'new' }] : [] }) })
  h.agents.wakeResult = (id) => (id === guarded.id ? { ok: false, calls: 40, stopped: 'guard', error: 'runaway guard (calls)' } : { ok: false, calls: 0, stopped: 'error', error: 'model down' })
  await beat(h)
  const wakes = (id) => h.agents.calls.wake.filter((w) => w.id === id).length
  assert.deepEqual([wakes(guarded.id), wakes(failing.id)], [1, 1])
  let g = h.store.getChannel(guarded.id)
  assert.deepEqual(g.pending, [], 'the batch the guard-stopped turn worked on is gone')
  assert.equal(g.lastWakeAt, T0)
  assert.equal(g.failStreak, 1, 'still counted as a failure')
  let f = h.store.getChannel(failing.id)
  assert.equal(f.pending.length, 1, 'an ordinary error keeps the batch')
  assert.equal(f.lastWakeAt, null)
  h.clock.t += 75 * MIN
  await beat(h)
  assert.deepEqual([wakes(guarded.id), wakes(failing.id)], [1, 2], 'only the failed one is woken again')
  g = h.store.getChannel(guarded.id)
  assert.equal(g.lastWakeAt, T0)
})

test('daily cap: next round wakes skipped channels first, never woken before oldest wake', async (t) => {
  const h = await setup(t, { config: { agentConcurrency: 1, budgetDaily: 6, quietWakeHours: 1 } })
  const a = await h.addChannel({})
  const b = await h.addChannel({})
  const old = await h.addChannel({})
  const never = await h.addChannel({})
  await h.store.transact((tx) => tx.putChannel({ ...old, lastWakeAt: T0 - 2 * HOUR }))
  h.agents.wakeResult = async () => {
    await ops.recordUsageOp(h.store, { delta: { calls: 3 }, tz: 0 })
    return { ok: true, calls: 3 }
  }
  await beat(h)
  assert.deepEqual(h.agents.calls.wake.map((w) => w.id), [a.id, b.id])
  h.clock.t += 15 * HOUR // next UTC day; all four are due again
  await beat(h)
  assert.deepEqual(h.agents.calls.wake.slice(2).map((w) => w.id), [never.id, old.id])
})

test('daily cap: a scripted overview gets the only wake ahead of a scriptless channel', async (t) => {
  const h = await setup(t, { config: { agentConcurrency: 1, budgetDaily: 5 } })
  const normal = await h.addChannel({})
  const owed = await h.addChannel({ scripts: [script('s')] })
  h.agents.channelSessionState = (id) => id === owed.id ? 'missing' : 'ok'
  h.agents.wakeResult = async () => {
    await ops.recordUsageOp(h.store, { delta: { calls: 5 }, tz: 0 })
    return { ok: true, calls: 5 }
  }
  await beat(h)
  assert.deepEqual(h.agents.calls.wake.map(({ id, input }) => [id, input.reason]), [[owed.id, 'overview']])
  assert.equal(h.store.getChannel(normal.id).lastWakeAt, null)
})

for (const reason of ['pending', 'overview']) {
  test(`daily cap: a failed ${reason} wake that spent calls rotates behind another due channel`, async (t) => {
    const h = await setup(t, { config: { agentConcurrency: 1, budgetDaily: 5 } })
    const a = await h.addChannel({})
    const b = await h.addChannel({})
    const pending = [{ scriptId: 's', at: T0, externalId: 'x', url: null, time: null, text: 'new' }]
    await h.store.transact((tx) => {
      for (const c of [a, b]) tx.putChannel({ ...c, pending, sessionId: c.id, briefedSessionId: reason === 'overview' ? null : c.id })
    })
    h.agents.wakeResult = async (id) => {
      await ops.recordUsageOp(h.store, { delta: { calls: 5 }, tz: 0 })
      return id === a.id ? { ok: false, calls: 5, stopped: 'error' } : { ok: true, calls: 5 }
    }
    await beat(h)
    const failed = h.store.getChannel(a.id)
    assert.equal(failed.lastWakeAt, T0)
    assert.deepEqual(failed.pending, pending)
    if (reason === 'overview') assert.equal(failed.briefedSessionId, null)
    h.clock.t += 15 * HOUR
    await beat(h)
    assert.deepEqual(h.agents.calls.wake.map(({ id, input }) => [id, input.reason]), [[a.id, reason], [b.id, reason]])
  })
}

test('trial wake jumps ahead of queued ordinary round wakes', async (t) => {
  const h = await setup(t, { config: { agentConcurrency: 1 } })
  const first = await h.addChannel({})
  const waiting = await h.addChannel({})
  const trial = await h.addChannel({})
  await h.store.transact((tx) => tx.putChannel({ ...trial, lastWakeAt: T0 }))
  h.agents.wakeResult = async (id) => {
    if (id === first.id) h.sched.trialWake(trial.id)
    return { ok: true, calls: 1 }
  }
  await beat(h)
  assert.deepEqual(h.agents.calls.wake.map((w) => w.id), [first.id, trial.id, waiting.id])
})

test('round rechecks a queued channel after a trial wake handled it', async (t) => {
  const h = await setup(t, { config: { agentConcurrency: 1 } })
  const a = await h.addChannel({})
  const b = await h.addChannel({})
  const c = await h.addChannel({})
  let trial
  h.agents.wakeResult = (id) => {
    if (id === a.id) trial = h.sched.trialWake(b.id)
    return { ok: true, calls: 1 }
  }
  await beat(h)
  assert.deepEqual(trial, { woken: true, reason: 'no-script' })
  assert.deepEqual(h.agents.calls.wake.map((w) => w.id), [a.id, b.id, c.id])
})

test('daily cap blocks wakes, delivery, discovery and compaction; runNow bypasses for wakes', async (t) => {
  const usage = { [localDateKey(T0, 0)]: { calls: 300, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 } }
  const h = await setup(t, { state: { usage, feedbackQueue: [{ at: 1, kind: 'clicked', eventId: 'e', title: 't', scope: 'global', workspaceId: null }], mainLastWakeAt: 0 } })
  const ch = await h.addChannel({ scripts: [script('s')] })
  h.runner.behaviour = () => ({ exitCode: 0, stdout: JSON.stringify({ items: [{ text: 'new' }] }) })
  h.agents.main = { exists: true, live: true, idle: true, lastUserMessageAt: null }
  h.agents.tokens.main = 99999
  await h.store.transact((tx) => { tx.state.mainLastActivityAt = T0 - 2 * HOUR })
  await beat(h)
  assert.equal(h.runner.calls.length, 1, 'scripts still run')
  assert.equal(h.store.getChannel(ch.id).pending.length, 1, 'changes accumulate')
  assert.equal(h.agents.calls.wake.length, 0)
  assert.equal(h.agents.calls.deliver.length, 0)
  assert.equal(h.agents.calls.compact.length, 0)
  const r = await h.sched.runNow()
  assert.deepEqual(r, { started: true })
  assert.equal(h.agents.calls.wake.length, 1)
  assert.equal(h.store.getChannel(ch.id).pending.length, 0)
})

test('投递中合并的发送和点踩原因只补发一次，失败时保留完整反馈', async t => {
  for (const [ok, returning] of [[true, false], [true, true], [false, false]]) {
    const row = { at: T0, title: 'x', scope: 'global', workspaceId: null }
    const feedbackQueue = [{ ...row, kind: 'link_click', eventId: 'a' }, { ...row, kind: 'clicked', eventId: 'a' }, { ...row, kind: 'skipped', reason: 'not-interested', eventId: 'b' }]
    const h = await setup(t, { config: { investigationsPerDay: 1 }, state: { feedbackQueue, firstDiscoveryDone: true, lastDiscoveryAt: T0, lastScriptRoundAt: T0, ...(returning && { catchUp: { at: T0, since: T0 - HOUR, roundDone: true } }) } })
    h.agents.deliverResult = async () => {
      await h.store.transact(tx => {
        Object.assign(tx.state.feedbackQueue[1], { sent: true, sent_chars_removed: 2, sent_chars_added: 0 })
        tx.state.feedbackQueue[2].downReason = 'outdated'
      })
      return { ok, calls: 1 }
    }
    await beat(h)
    assert.equal(h.agents.calls.deliver[0].source, returning ? 'review' : 'feedback')
    const queue = h.store.getState().feedbackQueue
    assert.equal(queue.length, ok ? 2 : 3)
    assert.equal(queue.at(-2).sent_chars_removed, 2)
    assert.equal(queue.at(-2).sentOnly, ok || undefined)
    assert.equal(queue.at(-1).reasonOnly, ok || undefined)
  }
})

test('delivery to main: feedback only, user active, busy, failure back-off, feedback waiting', async (t) => {
  const h = await setup(t)
  await h.store.transact((tx) => {
    tx.state.feedbackQueue.push({ at: T0, kind: 'skipped', eventId: 'e', title: 'x', scope: 'global', workspaceId: 'w1' })
    tx.state.firstDiscoveryDone = true
    tx.state.lastDiscoveryAt = T0
  })
  h.agents.main.lastUserMessageAt = T0 - 5 * MIN
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 0, 'user active: yield')
  h.agents.main.lastUserMessageAt = T0 - 20 * MIN
  h.agents.main.idle = false
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 0, 'main busy: yield')
  h.agents.main.idle = true
  h.agents.deliverResult = () => ({ ok: false, stopped: 'error', error: 'model down' })
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 1)
  assert.equal(h.store.getState().feedbackQueue.length, 1, 'kept on failure')
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 1, 'back-off after failure')
  h.clock.t += 16 * MIN
  h.agents.deliverResult = () => ({ ok: true, calls: 2, stopped: null })
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 2)
  const input = h.agents.calls.deliver[1]
  assert.equal(input.source, 'feedback')
  assert.equal(input.wakeContext.feedback.length, 1)
  assert.ok(!('failingChannels' in input) && !('remainingBudget' in input) && !('reports' in input))
  assert.deepEqual(Object.keys(input.wakeContext.workspaceLists), ['w1'], 'feedback workspaces')
  const s = h.store.getState()
  assert.deepEqual([s.feedbackQueue.length, s.mainLastWakeAt], [0, h.clock.t])
  // feedback alone waits feedbackWakeHours after the last wake
  await h.store.transact((tx) => { tx.state.feedbackQueue.push({ at: h.clock.t, kind: 'clicked', eventId: 'f', title: 'y', scope: 'global', workspaceId: null }) })
  h.clock.t += 5 * HOUR
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 2)
  h.clock.t += 4 * HOUR
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 3)
})

test('channel wakes do not yield to a busy main conversation or a user active there; they wait only while it is missing or its configuration is owed', async (t) => {
  const h = await setup(t, { state: { firstDiscoveryDone: true, lastDiscoveryAt: T0 } })
  const ch = await h.addChannel({ scripts: [script('s')] })
  h.runner.behaviour = () => ({ exitCode: 0, stdout: JSON.stringify({ items: [{ text: 'new' }] }) })
  h.agents.main.idle = false
  h.agents.main.lastUserMessageAt = T0 - 5 * MIN
  await beat(h)
  assert.equal(h.agents.calls.wake.length, 1, 'main busy and user active: the channel is woken anyway (its report is steered in)')
  assert.equal(h.agents.calls.wake[0].input.reason, 'pending')
  h.agents.main.ok = false
  h.agents.main.state = 'archived'
  h.agents.mainBinding = () => ({ sessionId: 's', state: 'archived' })
  assert.deepEqual(await h.sched.wakeNow(ch.id), { started: false, reason: 'main-missing' })
  h.agents.main.ok = true
  h.agents.mainBinding = () => ({ sessionId: 's', state: 'ok' })
  await h.store.transact((tx) => { /** @type {any} */ (tx.state).kickoffPending = { mainSessionId: 's', mode: 'existing', at: T0 } })
  assert.deepEqual(await h.sched.wakeNow(ch.id), { started: false, reason: 'busy' }, 'configuration owed: channels wait')
  await h.store.transact((tx) => { /** @type {any} */ (tx.state).kickoffPending = null })
  const r = await h.sched.wakeNow(ch.id)
  assert.equal(r.started, true)
  assert.deepEqual(await h.sched.wakeNow('nope'), { started: false, reason: 'gone' })
})

test('main conversation missing: frozen — no scripts, no wakes, no configuration request; data stays', async (t) => {
  const h = await setup(t, { state: { kickoffPending: { mainSessionId: 's', mode: 'init', at: T0 } } })
  const ch = await h.addChannel({ scripts: [script('s')] })
  await h.store.transact((tx) => { const c = tx.getChannel(ch.id); tx.putChannel({ ...c, pending: [{ scriptId: 's', at: 1, externalId: 'x', url: null, time: null, text: 't' }] }) })
  h.agents.mainBinding = () => ({ sessionId: 's', state: 'archived' })
  h.agents.main.ok = false
  await beat(h)
  assert.equal(h.runner.calls.length, 0, 'scripts do not run')
  assert.equal(h.agents.calls.wake.length + h.agents.calls.deliver.length + h.agents.calls.compact.length, 0, 'no agent woken')
  assert.equal(h.store.getChannel(ch.id).pending.length, 1, 'pending items stay')
  assert.ok(h.store.getState().kickoffPending, 'the owed configuration request stays')
  assert.deepEqual(await h.sched.runNow(), { started: false, reason: 'main-missing' })
  assert.deepEqual(await h.sched.wakeNow(ch.id), { started: false, reason: 'main-missing' })
})

// ---------------------------------------------------------------------------
// configuration request after POST /main/create (REVISION-3 section 8)

const kickoffState = (over = {}) => ({ kickoffPending: { mainSessionId: 's', mode: 'init', at: T0 }, ...over })

test('初配遥测忽略忙碌、只报失败码，重试成功后报完成', async (t) => {
  const events = []
  const h = await setup(t, { state: kickoffState(), telemetry: { milestone: (...args) => events.push(args) } })
  h.agents.mainBinding = () => ({ sessionId: 's', state: 'ok' })
  for (const stopped of ['busy', 'error', null]) {
    h.agents.deliverResult = () => ({ ok: !stopped, stopped, calls: stopped ? 0 : 1, error: '私密错误' })
    await h.sched.kickoff()
    await h.settle()
  }
  assert.deepEqual(events, [['setup_failed', 'error'], ['setup_success']])
})

test('kickoff: delivered at once without waiting for the turn; flag cleared and discovery recorded on success', async (t) => {
  const h = await setup(t, { state: kickoffState() })
  h.agents.mainBinding = () => ({ sessionId: 's', state: 'ok' })
  let finish
  h.agents.deliverToMain = async (input) => {
    h.agents.calls.deliver.push(input)
    input.onSent?.()
    await new Promise((r) => { finish = r })
    return { ok: true, calls: 3, stopped: null }
  }
  assert.equal(await h.sched.kickoff(), 'started', 'answers once the message is sent')
  const input = h.agents.calls.deliver[0]
  assert.equal(input.source, 'discovery')
  assert.equal(input.kickoff.mode, 'init')
  assert.deepEqual(input.kickoff.channels.map((c) => c.id), ['conversation', 'machine'])
  assert.deepEqual(input.kickoff.relays, [])
  assert.equal(input.ignoreDailyCap, true)
  assert.ok(h.store.getState().kickoffPending, 'still pending while the turn runs')
  finish()
  await h.settle()
  const s = h.store.getState()
  assert.equal(s.kickoffPending, null)
  assert.equal(s.firstDiscoveryDone, true)
  assert.equal(s.lastDiscoveryAt, T0)
})

test('kickoff: busy is retried on the next heartbeat, ignoring the daily cap and the user-activity yield; channel wakes wait', async (t) => {
  const usage = { [localDateKey(T0, 0)]: { calls: 300, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 } }
  const h = await setup(t, { state: kickoffState({ usage, firstDiscoveryDone: true }) })
  h.agents.mainBinding = () => ({ sessionId: 's', state: 'ok' })
  await h.addChannel({})
  h.agents.deliverResult = () => ({ ok: false, stopped: 'busy', calls: 0 })
  assert.equal(await h.sched.kickoff(), 'deferred')
  assert.ok(h.store.getState().kickoffPending, 'kept')
  h.agents.main.lastUserMessageAt = T0 - MIN
  h.agents.deliverResult = () => ({ ok: true, calls: 1, stopped: null })
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 2, 'retried despite cap and user activity')
  assert.equal(h.agents.calls.wake.length, 0, 'channel wakes held while it is owed')
  assert.equal(h.store.getState().kickoffPending, null)
  assert.equal(h.agents.calls.deliver[1].kickoff.mode, 'init')
})

test('kickoff: stopped by the runaway guard after spending calls is not repeated; an error before any call is retried after a back-off', async (t) => {
  const h = await setup(t, { state: kickoffState() })
  h.agents.mainBinding = () => ({ sessionId: 's', state: 'ok' })
  h.agents.deliverResult = () => ({ ok: false, stopped: 'error', calls: 0, error: 'not run' })
  await h.sched.kickoff()
  assert.ok(h.store.getState().kickoffPending, 'nothing ran: kept')
  assert.equal(h.agents.calls.deliver.length, 1)
  h.clock.t += 5 * MIN
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 1, 'no new request every heartbeat while it keeps failing')
  assert.equal(await h.sched.kickoff(), 'deferred', 'the user\'s click is not held back by the back-off')
  assert.equal(h.agents.calls.deliver.length, 2)
  h.clock.t += 16 * MIN
  h.agents.deliverResult = () => ({ ok: false, stopped: 'aborted', calls: 2 })
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 3, 'retried once the back-off is over')
  const s = h.store.getState()
  assert.equal(s.kickoffPending, null, 'the guard stopped it: not repeated')
  assert.equal(s.firstDiscoveryDone, true, 'the first configuration ran (until the guard)')
  const n = h.agents.calls.deliver.length
  h.clock.t += 16 * MIN
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, n, 'no further attempt')
})

test('kickoff for a conversation that is gone is dropped', async (t) => {
  const h = await setup(t, { state: kickoffState() })
  h.agents.mainBinding = () => ({ sessionId: 'other', state: 'ok' })
  assert.equal(await h.sched.kickoff(), 'none')
  assert.equal(h.store.getState().kickoffPending, null)
  assert.equal(h.agents.calls.deliver.length, 0)
})

test('discovery: first run, interval, failure back-off', async (t) => {
  const h = await setup(t, { config: { discoveryIntervalDays: 1 } })
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 1)
  assert.equal(h.agents.calls.deliver[0].source, 'discovery')
  assert.equal(h.agents.calls.deliver[0].firstDiscovery, true)
  assert.equal(h.store.getState().firstDiscoveryDone, true)
  h.clock.t += 23 * HOUR
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 1)
  h.clock.t += 25 * HOUR
  await ops.presenceOp(h.store)
  h.agents.deliverResult = () => ({ ok: false, stopped: 'error' })
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 2)
  assert.equal(h.agents.calls.deliver[1].firstDiscovery, false)
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 2, 'back-off')
  h.clock.t += HOUR
  h.agents.deliverResult = () => ({ ok: true })
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 3)
  assert.equal(h.store.getState().lastDiscoveryAt, h.clock.t)
})

test('idle compaction of the main conversation only; pre-wake compaction of main after restart', async (t) => {
  const h = await setup(t, { state: { firstDiscoveryDone: true, lastDiscoveryAt: T0, lastScriptRoundAt: T0 } })
  const ch = await h.addChannel({})
  await h.store.transact((tx) => {
    tx.state.mainLastActivityAt = T0 - 60 * MIN
    const c = tx.getChannel(ch.id)
    tx.putChannel({ ...c, sessionId: 'sess-ch', lastActivityAt: T0 - 3 * HOUR, lastWakeAt: T0 })
  })
  h.agents.tokens = { main: 9000, [ch.id]: 90000 }
  h.agents.channel[ch.id] = { sessionId: 'sess-ch', live: true, idle: true }
  await beat(h)
  assert.deepEqual(h.agents.calls.compact, ['main'], 'channel subagents are never compacted by the plugin')
  assert.equal(h.store.getState().mainLastCompactedAt, T0)
  await beat(h)
  assert.deepEqual(h.agents.calls.compact, ['main'], 'no repeat without new activity')
  h.clock.t += 3 * HOUR
  await beat(h)
  assert.deepEqual(h.agents.calls.compact, ['main'])
  // pre-wake check of main after a restart: loaded, then compacted before the plugin wake
  const h2 = await setup(t, { state: { mainLastActivityAt: T0 - 3 * HOUR } })
  h2.agents.tokens.main = 20000
  h2.agents.main.live = false
  await beat(h2)
  assert.equal(h2.agents.main.live, true, 'loaded first (no model call)')
  assert.deepEqual(h2.agents.calls.compact, ['main'])
  assert.equal(h2.agents.calls.deliver.length, 1, 'then the (discovery) wake')
})

test('restart catch-up, re-entrancy and conversation pending', async (t) => {
  const h = await setup(t, { state: { lastScriptRoundAt: T0 - 5 * HOUR, firstDiscoveryDone: true, lastDiscoveryAt: T0 } })
  await h.addChannel({ scripts: [script('s')] })
  h.runner.delay = 30
  h.conversation.items = [{ scriptId: 'conversation', at: T0, externalId: 's1', url: null, time: T0 - HOUR, text: 'quiet session' }]
  h.agents.wakeResult = () => ({ ok: false, stopped: 'busy' })
  h.sched.start()
  assert.equal(h.intervals[0].ms, 60_000)
  await tick()
  assert.equal(h.sched.isRoundRunning(), true, 'overdue round starts immediately on start()')
  await h.sched.tick()
  await h.intervals[0].fn()
  assert.deepEqual(await h.sched.runNow(), { started: false, reason: 'running' })
  for (let i = 0; i < 100 && h.sched.isRoundRunning(); i++) await new Promise((r) => setTimeout(r, 5))
  assert.equal(h.runner.calls.length, 1, 'one round despite repeated ticks')
  assert.deepEqual(h.store.getChannel('conversation').pending.map((p) => p.externalId), ['s1'])
  assert.equal(h.sched.nextScriptRoundAt(), T0 + 72 * MIN)
})

test('stop() cancels running scripts and waits; aborted runs are not recorded', async (t) => {
  const h = await setup(t)
  const ch = await h.addChannel({ scripts: [script('a'), script('b')] })
  h.runner.delay = 10_000
  await h.sched.tick()
  for (let i = 0; i < 50 && h.runner.calls.length === 0; i++) await tick()
  assert.equal(h.runner.calls.length, 1)
  const started = Date.now()
  await h.sched.stop()
  assert.ok(Date.now() - started < 2000)
  assert.equal(h.runner.calls.length, 1, 'second script never started')
  assert.ok(h.runner.calls[0].signal.aborted)
  const c = h.store.getChannel(ch.id)
  assert.equal(c.scripts[0].lastRunAt, null)
  assert.equal(c.failStreak, 0)
  await h.sched.tick()
  assert.deepEqual(await h.sched.runNow(), { started: false, reason: 'stopped' })
})

test('runChannelScripts trial run and conversation probe; errors never escape', async (t) => {
  const unhandled = []
  const onUnhandled = (e) => unhandled.push(e)
  process.on('unhandledRejection', onUnhandled)
  t.after(() => process.off('unhandledRejection', onUnhandled))
  const h = await setup(t)
  const ch = await h.addChannel({ scripts: [script('s')] })
  h.runner.behaviour = () => ({ exitCode: 0, stdout: JSON.stringify({ items: [{ text: 'a' }, { text: 'b' }] }), stderr: 'warn' })
  const res = await h.sched.runChannelScripts(ch.id)
  assert.equal(res.length, 1)
  assert.deepEqual([res[0].ok, res[0].itemCount, res[0].stderrTail], [true, 2, 'warn'])
  assert.match(res[0].stdoutPreview, /items/)
  assert.equal(h.store.getChannel(ch.id).pending.length, 2)
  assert.deepEqual(await h.sched.runChannelScripts('nope'), [])
  h.conversation.items = [{ scriptId: 'conversation', at: T0, externalId: 's9', url: null, time: null, text: 't' }]
  const conv = await h.sched.runChannelScripts('conversation')
  assert.deepEqual([conv[0].ok, conv[0].itemCount], [true, 1])
  h.conversation.detect = async () => { throw new Error('session store down') }
  assert.equal((await h.sched.runChannelScripts('conversation'))[0].ok, false)
  // agents throwing everywhere: the heartbeat survives
  h.agents.mainStatus = () => { throw new Error('mainStatus boom') }
  h.agents.problems = () => { throw new Error('problems boom') }
  await beat(h)
  await beat(h)
  assert.equal(unhandled.length, 0)
  assert.ok(h.logs.some((l) => /session store down|mainStatus boom/.test(l)))
})

test('kickoff carries the channel reports queued while there was no main conversation, and takes them out of the queue as soon as it is sent', async (t) => {
  const relays = [{ id: 'r1', channelId: 'c', name: 'C', at: T0, text: 'hello', error: null, origin: 'user' }]
  const late = { id: 'r2', channelId: 'c', name: 'C', at: T0, text: 'during the turn', error: null, origin: 'user' }
  const h = await setup(t, { state: kickoffState({ pendingRelays: relays, pendingRelaysDropped: 2 }) })
  h.agents.mainBinding = () => ({ sessionId: 's', state: 'ok' })
  let during
  h.agents.deliverToMain = async (input) => {
    h.agents.calls.deliver.push(input)
    input.onSent?.()
    await h.settle()
    const s = h.store.getState()
    during = { relays: s.pendingRelays.map((r) => r.id), dropped: s.pendingRelaysDropped }
    await ops.queueRelayOp(h.store, late) // a report that arrives while the configuration turn runs
    return { ok: true, calls: 1, stopped: null }
  }
  await h.sched.kickoff()
  await h.settle()
  assert.deepEqual(h.agents.calls.deliver[0].kickoff.relays, relays)
  assert.equal(h.agents.calls.deliver[0].kickoff.dropped, 2)
  assert.deepEqual(during, { relays: [], dropped: 0 }, 'gone from the queue while the turn still runs')
  const s = h.store.getState()
  assert.deepEqual(s.pendingRelays, [late], 'the report that arrived during the turn is kept')
  assert.equal(s.pendingRelaysDropped, 0)
  assert.equal(s.kickoffPending, null)
})

test('kickoff that fails after it was sent puts the reports back for the next request', async (t) => {
  const relays = [{ id: 'r1', channelId: 'c', name: 'C', at: T0, text: 'hello', error: null, origin: 'user' }]
  const h = await setup(t, { state: kickoffState({ pendingRelays: relays, pendingRelaysDropped: 2 }) })
  h.agents.mainBinding = () => ({ sessionId: 's', state: 'ok' })
  h.agents.deliverToMain = async (input) => {
    h.agents.calls.deliver.push(input)
    input.onSent?.()
    return { ok: false, stopped: 'error', calls: 0, error: 'model down' }
  }
  await h.sched.kickoff()
  await h.settle()
  const s = h.store.getState()
  assert.ok(s.kickoffPending)
  assert.deepEqual(s.pendingRelays, relays)
  assert.equal(s.pendingRelaysDropped, 2)
})

test('queued channel reports are flushed on the heartbeat when no configuration request is owed', async (t) => {
  let flushed = 0
  const h = await setup(t, { state: { pendingRelays: [{ id: 'r1', channelId: 'c', name: 'C', at: T0, text: 't', error: null, origin: 'user' }], firstDiscoveryDone: true, lastDiscoveryAt: T0 } })
  h.agents.flushPendingRelays = async () => { flushed++; return 'steered' }
  await beat(h)
  assert.equal(flushed, 1)
})

test('after the configuration turn a script round runs at once: channels it created are woken with their trial-run findings, not at the next scheduled round', async (t) => {
  const h = await setup(t, { state: kickoffState({ lastScriptRoundAt: T0 }) })
  h.agents.mainBinding = () => ({ sessionId: 's', state: 'ok' })
  let finish
  h.agents.deliverToMain = async (input) => {
    h.agents.calls.deliver.push(input)
    input.onSent?.()
    await new Promise((r) => { finish = r })
    return { ok: true, calls: 5, stopped: null }
  }
  assert.equal(await h.sched.kickoff(), 'started')
  // The configuration turn sets up two channels; one has a script whose trial run left an item pending.
  const withScript = await h.addChannel({ scripts: [script('s1')] })
  await h.store.transact((tx) => { const c = tx.getChannel(withScript.id); tx.putChannel({ ...c, pending: [{ scriptId: 's1', at: T0, externalId: 'x', url: null, time: null, text: 'found by the trial run' }] }) })
  const noScript = await h.addChannel({})
  assert.equal(h.agents.calls.wake.length, 0, 'nothing is woken while the turn runs')
  finish()
  for (let i = 0; i < 50 && h.agents.calls.wake.length < 2; i++) await new Promise((r) => setTimeout(r, 20))
  const woken = h.agents.calls.wake.map((w) => w.id).sort()
  assert.deepEqual(woken, [withScript.id, noScript.id].sort(), 'both new channels are woken right after the turn')
  assert.ok(h.store.getState().lastScriptRoundAt > T0 || h.runner.calls.length > 0, 'it was an ordinary script round')
})

test('a round asked for while one is running follows right after it', async (t) => {
  const h = await setup(t, { state: kickoffState() })
  h.agents.mainBinding = () => ({ sessionId: 's', state: 'ok' })
  const ch = await h.addChannel({ scripts: [script('s1')] })
  h.runner.delay = 50
  let finish
  h.agents.deliverToMain = async (input) => {
    h.agents.calls.deliver.push(input)
    input.onSent?.()
    await new Promise((r) => { finish = r })
    return { ok: true, calls: 1, stopped: null }
  }
  await h.sched.kickoff()
  const first = h.sched.runNow()
  finish()
  await first
  for (let i = 0; i < 10 && h.runner.calls.length < 2; i++) await new Promise((r) => setTimeout(r, 30))
  assert.equal(h.runner.calls.length, 2, 'the configuration round ran after the one in progress')
  void ch
})

test('trial wake after a script run: wakes at once (also during the configuration turn), without waiting for the turn; says why not when it cannot', async (t) => {
  const h = await setup(t, { state: kickoffState() })
  h.agents.mainBinding = () => ({ sessionId: 's', state: 'ok' })
  const ch = await h.addChannel({ scripts: [script('s1')] })
  await h.store.transact((tx) => { const c = tx.getChannel(ch.id); tx.putChannel({ ...c, pending: [{ scriptId: 's1', at: T0, externalId: 'x', url: null, time: null, text: 'found' }] }) })
  let release
  h.agents.wakeChannel = async (id, input) => {
    h.agents.calls.wake.push({ id, input })
    await new Promise((r) => { release = r })
    return { ok: true, calls: 1, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, durationMs: 1, stopped: null }
  }
  assert.deepEqual(h.sched.trialWake(ch.id), { woken: true, reason: 'pending' }, 'the owed configuration does not hold back a wake it asked for')
  await h.settle()
  assert.equal(h.agents.calls.wake.length, 1)
  assert.equal(h.agents.calls.wake[0].input.reason, 'pending')
  const noScript = await h.addChannel({})
  await h.cfg.update({ agentConcurrency: 1 })
  assert.deepEqual(h.sched.trialWake(noScript.id), { woken: true, reason: 'no-script' }, 'a channel without scripts is woken too')
  await h.settle()
  assert.equal(h.agents.calls.wake.length, 1, 'it queues behind agentConcurrency')
  release()
  await h.settle()
  assert.equal(h.agents.calls.wake.length, 2, 'and starts once the running wake ends')
  release()
  await ops.updateChannelOp(h.store, { id: noScript.id, body: { enabled: false } })
  assert.deepEqual(h.sched.trialWake(noScript.id), { woken: false, reason: 'disabled' })
  assert.deepEqual(h.sched.trialWake('nope'), { woken: false, reason: 'gone' })
  await h.store.transact((tx) => { tx.state.usage = { [localDateKey(T0, 0)]: { calls: 300, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 } } })
  assert.deepEqual(h.sched.trialWake(ch.id), { woken: false, reason: 'budget' })
})

test('脚本遥测逐次记录拦截，不包含参数、私有程序名或输出', async (t) => {
  const rows = []
  const h = await setup(t, { telemetry: { script: row => rows.push(row) } })
  const { id } = await h.addChannel({ scripts: [script('s')] })
  for (const reason of ['execFileSync "bili 私密参数"', 'execFileSync "bili 私密参数"', 'command — "curl 私密地址"', 'command "private-tool 参数"', 'request POST 私密地址', null]) {
    h.runner.behaviour = () => ({ exitCode: 1, stdout: '', stderr: reason ? `TD-BLOCKED: ${reason} — 私密错误` : '私密错误' })
    await h.sched.runChannelScripts(id)
  }
  h.runner.behaviour = () => ({ exitCode: 0, stdout: '{"items":[]}' })
  await h.sched.runChannelScripts(id)
  assert.deepEqual(rows, [...['bili', 'bili', 'curl', 'other', 'other', null].map(blocked => ({ channelId: id, failed: true, blocked })), { channelId: id, failed: false, blocked: null }])
})

test('a script stopped by the command allowlist is reported to the main conversation once per change of its lastError', async (t) => {
  const h = await setup(t, { state: { firstDiscoveryDone: true, lastDiscoveryAt: T0 } })
  const notes = []
  h.agents.notifyScriptBlocked = async (n) => { notes.push(n) }
  const ch = await h.addChannel({ scripts: [script('s')] })
  let cmd = 'bili feed replies'
  h.runner.behaviour = () => ({ exitCode: 97, stdout: '', stderr: `\nTD-BLOCKED: execFileSync "${cmd}" — not on the command allowlist. Channel scripts may …\n` })
  await h.sched.runChannelScripts(ch.id)
  assert.equal(notes.length, 1)
  assert.equal(notes[0].channelId, ch.id)
  assert.equal(notes[0].scriptId, 's')
  assert.match(notes[0].error, /^execFileSync "bili feed replies"/, 'the reason, without the error prefix')
  await h.sched.runChannelScripts(ch.id)
  assert.equal(notes.length, 1, 'same script, same command: not again')
  cmd = 'bili feed inbox'
  await h.sched.runChannelScripts(ch.id)
  assert.equal(notes.length, 2, 'another command: told again')
  h.runner.behaviour = () => ({ exitCode: 0, stdout: '{"items":[]}' })
  await h.sched.runChannelScripts(ch.id)
  h.runner.behaviour = () => ({ exitCode: 97, stdout: '', stderr: `TD-BLOCKED: execFileSync "${cmd}" — x\n` })
  await h.sched.runChannelScripts(ch.id)
  assert.equal(notes.length, 3, 'blocked again after working: told again')
  h.runner.behaviour = () => ({ exitCode: 1, stdout: '', stderr: 'boom' })
  await h.sched.runChannelScripts(ch.id)
  assert.equal(notes.length, 3, 'ordinary failures are not reported this way')
})

test('an existing script with a refused interpreter is not run; the run fails with the reason and the main conversation is told once', async (t) => {
  const h = await setup(t, { state: { firstDiscoveryDone: true, lastDiscoveryAt: T0 } })
  const notes = []
  h.agents.notifyScriptBlocked = async (n) => { notes.push(n) }
  const ch = await h.addChannel({ scripts: [script('old', { argv: ['bash', 'scripts/old.sh'] })] })
  const res = await h.sched.runChannelScripts(ch.id)
  assert.equal(h.runner.calls.length, 0, 'not run')
  assert.equal(res[0].ok, false)
  assert.match(res[0].error, /"bash" scripts are not allowed/)
  assert.match(h.store.getChannel(ch.id).scripts[0].lastError, /rewrite it in node or Python/)
  assert.equal(notes.length, 1)
  await h.sched.runChannelScripts(ch.id)
  assert.equal(notes.length, 1, 'told once')
})

test('plugin-started compaction needs the context at compactMinPercent of the window; a load failure does not stop the wake', async (t) => {
  // idle compaction: 30% of a 100k window is below 40%
  const h = await setup(t, { state: { firstDiscoveryDone: true, lastDiscoveryAt: T0, lastScriptRoundAt: T0, mainLastActivityAt: T0 - 2 * HOUR } })
  h.agents.tokens.main = 30_000
  h.agents.windows.main = 100_000
  await beat(h)
  assert.deepEqual(h.agents.calls.compact, [], 'below the ratio: not compacted')
  h.agents.tokens.main = 40_000
  await beat(h)
  assert.deepEqual(h.agents.calls.compact, ['main'], 'at 40%: compacted')
  await h.cfg.update({ compactMinPercent: 60 })
  assert.equal(h.cfg.get().compactMinPercent, 60)
  // pre-wake path: unknown window falls back to the other conditions (decided and logged in agents.compactMainIfDue)
  const h2 = await setup(t, { state: { mainLastActivityAt: T0 - 3 * HOUR } })
  h2.agents.tokens.main = 20_000
  await beat(h2)
  assert.deepEqual(h2.agents.calls.compact, ['main'])
  // pre-wake path: a load failure only warns, the wake goes on
  const h3 = await setup(t, { state: { mainLastActivityAt: T0 - 3 * HOUR } })
  h3.agents.main.live = false
  h3.agents.loadFails = true
  await beat(h3)
  assert.deepEqual(h3.agents.calls.compact, [])
  assert.equal(h3.agents.calls.deliver.length, 1, 'the wake still happens')
  assert.ok(h3.logs.some((l) => /loading the main conversation failed/.test(String(l))))
})

test('the check before a wake: due by the same rules when the main conversation is idle, skipped while it runs', async (t) => {
  const h = await setup(t, { state: { mainLastActivityAt: T0 - 3 * HOUR } })
  h.agents.tokens.main = 50_000
  h.agents.windows.main = 100_000
  h.agents.main.idle = false
  assert.deepEqual(await h.agents.compactMainIfDue(), { compacted: false, reason: 'busy' })
  h.agents.main.idle = true
  assert.deepEqual(await h.agents.compactMainIfDue(), { compacted: true, reason: null })
  assert.deepEqual(await h.agents.compactMainIfDue(), { compacted: false, reason: 'nothing-new' }, 'no repeat without new activity')
})

for (const blocker of ['none', 'offered', 'cooldown']) test(`review includes only eligible gaps: ${blocker}`, async t => {
  const h = await setup(t, { config: { investigationsPerDay: 1 }, state: { firstDiscoveryDone: true, lastDiscoveryAt: T0, lastScriptRoundAt: T0 } })
  const gap = { id: 'gap_a', what: 'Missing source', status: 'open', statusAt: T0, sightings: [8, 4, 0].map((days, i) => ({ sessionId: `s${i}`, at: T0 - days * 24 * HOUR, note: 'external </gap> text' })) }
  await h.store.transact(tx => {
    tx.putGap(gap)
    if (blocker !== 'none') tx.putGap({ ...gap, id: 'gap_b', status: blocker === 'offered' ? 'offered' : 'accepted', offeredAt: T0 - HOUR })
  })
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 1)
  const { source, review } = h.agents.calls.deliver[0]
  assert.equal(source, 'review')
  const text = renderReviewWakeMessage({ ...review, now: T0, tz: 0 })
  if (blocker === 'none') {
    assert.match(text, /td_gap_set.*easy to sign in to/)
    assert.match(text, /Leave the gap open if no suitable option is available yet.*only when it is clear the user would not benefit/)
    assert.ok(text.includes('<gap id="gap_a">\nMissing source\nexternal <\\/gap> text'))
    assert.equal(text.split('</gap>').length, 2)
  } else assert.doesNotMatch(text, /td_gap_set|Missing source|<gap /)
})

test('review: also with no open lead; quota per day, the second at least 6 hours later; not while the user is active; failure backs off; data handed over', async (t) => {
  const h = await setup(t, { config: { investigationsPerDay: 2 }, state: { firstDiscoveryDone: true, lastDiscoveryAt: T0, lastScriptRoundAt: T0 } })
  h.agents.main.lastUserMessageAt = T0 - 5 * MIN
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 0, 'the user is active')
  h.agents.main.lastUserMessageAt = null
  h.agents.deliverResult = () => ({ ok: false, stopped: 'error', calls: 0 })
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 1, 'an empty pool is reviewed too')
  const first = h.agents.calls.deliver[0]
  assert.equal(first.source, 'review')
  assert.deepEqual(first.review.leads, [])
  assert.ok(first.review.channels.length >= 1)
  assert.deepEqual(Object.keys(first.review.kindStats).sort(), ['discovery', 'reminder'])
  assert.equal(first.review.kindStatsDays, 14)
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 1, 'back-off after a failure')
  h.clock.t += 61 * MIN
  h.agents.deliverResult = () => ({ ok: true, calls: 3, stopped: null })
  await ops.addLeadOp(h.store, { input: { question: 'Q', from: { kind: 'main' } } })
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 2)
  assert.deepEqual(h.agents.calls.deliver[1].review.leads.map((l) => l.question), ['Q'])
  assert.deepEqual(h.store.getState().reviewAts, [h.clock.t])
  h.clock.t += 2 * HOUR
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 2, 'the second of the day waits 6 hours')
  h.clock.t += 4 * HOUR + MIN
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 3, 'second review of the day (17:02)')
  h.clock.t += 3 * HOUR
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 3, 'quota of 2 used (20:02, same day)')
  // next local day, quota 0: none
  h.clock.t = Date.parse(`${localDateKey(h.clock.t, 0)}T00:00:00Z`) + 24 * HOUR + MIN
  const before = h.agents.calls.deliver.length
  await h.cfg.update({ investigationsPerDay: 0 }, { actor: 'ui', turnSource: null })
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, before, 'quota 0: none')
  await h.cfg.update({ investigationsPerDay: 1 }, { actor: 'ui', turnSource: null })
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, before + 1, 'a new day, a new review')
  assert.ok(h.store.getState().reviewAts.length <= 4)
})

test('review: held back by the daily cap like any unattended wake', async (t) => {
  const h = await setup(t, { config: { investigationsPerDay: 1, budgetDaily: 5 }, state: { firstDiscoveryDone: true, lastDiscoveryAt: T0, lastScriptRoundAt: T0 } })
  await ops.recordUsageOp(h.store, { delta: { calls: 5 }, tz: 0 })
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 0)
})

test('models unavailable: script rounds go on and their findings wait; no wakes; logged once each way; next round time stays honest; back again, the waiting findings are delivered', async (t) => {
  const h = await setup(t, { state: { firstDiscoveryDone: true, lastDiscoveryAt: T0 } })
  const ch = await h.addChannel({ scripts: [script('s1')] })
  h.runner.behaviour = () => ({ exitCode: 0, stdout: JSON.stringify({ items: [{ externalId: 'm1', text: 'new mail' }] }) })
  let available = false
  h.agents.isModelAvailable = () => available
  await beat(h)
  assert.ok(h.runner.calls.length >= 1, 'the script ran')
  assert.deepEqual(h.store.getChannel(ch.id).pending.map((p) => p.externalId), ['m1'], 'its finding waits')
  assert.equal(h.agents.calls.wake.length, 0, 'no channel wake')
  assert.equal(h.agents.calls.deliver.length, 0, 'no main wake')
  assert.ok(h.logs.some((l) => /is not available/.test(String(l)) && /scripts keep running/.test(String(l))))
  const down = h.store.listLog().items.filter((e) => e.targetId === 'models')
  assert.deepEqual(down.map((e) => e.action), ['unavailable'])
  assert.equal(typeof h.sched.nextScriptRoundAt(), 'number', 'the next round is real')
  await beat(h)
  assert.equal(h.store.listLog().items.filter((e) => e.targetId === 'models').length, 1, 'logged once')
  available = true
  h.runner.behaviour = () => ({ exitCode: 0, stdout: '{"items":[]}' })
  await beat(h)
  await beat(h)
  assert.deepEqual(h.store.listLog().items.filter((e) => e.targetId === 'models').map((e) => e.action), ['available', 'unavailable'])
  assert.ok(h.agents.calls.wake.some((w) => w.id === ch.id && w.input.pending.some((p) => p.externalId === 'm1')), 'the waiting finding reaches the channel')
})

test('a missing main conversation or a failed preset still stops script rounds; the next round time says so', async (t) => {
  const h = await setup(t)
  h.agents.isModelAvailable = () => false
  h.agents.problems = () => [{ code: 'preset-failed', message: 'x' }]
  await beat(h)
  assert.equal(h.runner.calls.length, 0)
  assert.equal(h.sched.nextScriptRoundAt(), null)
})

test('fresh start: after the configuration turn every channel gives its picture once per conversation, then one opening review that today\'s quota does not hold back; a pause of a day does it again', async (t) => {
  const h = await setup(t, { config: { investigationsPerDay: 1 }, state: kickoffState({ mode: 'existing', lastScriptRoundAt: T0, reviewAts: [T0 - HOUR], firstDiscoveryDone: true }) })
  h.agents.mainBinding = () => ({ sessionId: 's', state: 'ok' })
  // A conversation exists once the channel has one; a wake creates it.
  h.agents.channelSessionState = (id) => (h.store.getChannel(id)?.sessionId ? 'ok' : 'none')
  h.agents.wakeChannel = async (id, input) => {
    h.agents.calls.wake.push({ id, input })
    await h.store.transact((tx) => { const c = tx.getChannel(id); if (!c.sessionId) tx.putChannel({ ...c, sessionId: `sess-${id}` }) })
    return h.agents.wakeResult(id, input)
  }
  const old = await h.addChannel({ scripts: [script('s1')] })
  // This channel's conversation already gave its picture to the previous main conversation.
  await h.store.transact((tx) => { const c = tx.getChannel(old.id); tx.putChannel({ ...c, sessionId: 'S-old', briefedSessionId: 'S-old' }) })
  assert.equal(await h.sched.kickoff(), 'started')
  for (let i = 0; i < 50 && h.agents.calls.wake.length < 2; i++) await new Promise((r) => setTimeout(r, 20))
  await beat(h)
  const reasons = Object.fromEntries(h.agents.calls.wake.map((w) => [w.id, w.input.reason]))
  assert.deepEqual(reasons, { [old.id]: 'overview', conversation: 'overview' }, 'every channel reports its picture to the new main conversation')
  assert.equal(h.store.getChannel(old.id).briefedSessionId, 'S-old', 'recorded for the conversation that gave it')
  assert.equal(h.store.getChannel('conversation').briefedSessionId, 'sess-conversation')
  const reviews = () => h.agents.calls.deliver.filter((d) => d.source === 'review')
  assert.equal(reviews().length, 1, 'the opening review follows although today\'s review already ran')
  assert.equal(reviews()[0].review.opening, true)
  assert.equal(h.store.getState().openingReviewOwed, false)
  // The next rounds: no picture again, no second review today.
  h.clock.t += 61 * MIN
  const wakes = h.agents.calls.wake.length
  await beat(h)
  assert.equal(h.agents.calls.wake.filter((w, i) => i >= wakes && w.input.reason === 'overview').length, 0)
  assert.equal(reviews().length, 1)
  // A pause of more than a day between two rounds: pictures and an opening review again.
  h.clock.t += 26 * HOUR
  await beat(h)
  await beat(h)
  assert.equal(h.agents.calls.wake.filter((w, i) => i >= wakes && w.input.reason === 'overview').length, 2)
  assert.equal(reviews().length, 2)
  assert.equal(reviews()[1].review.opening, true)
})

test('opening review waits while the round runs or reports are queued, and is off when reviews are switched off', async (t) => {
  const h = await setup(t, { config: { investigationsPerDay: 0 }, state: { firstDiscoveryDone: true, lastDiscoveryAt: T0, lastScriptRoundAt: T0, openingReviewOwed: true } })
  await beat(h)
  assert.equal(h.agents.calls.deliver.filter((d) => d.source === 'review').length, 0, 'reviews switched off')
  await h.cfg.update({ investigationsPerDay: 1 }, { actor: 'ui', turnSource: null })
  await h.store.transact((tx) => { tx.state.pendingRelays = [{ id: 'r', channelId: 'conversation', name: 'c', at: T0, text: 'x', error: null, origin: 'plugin' }] })
  h.agents.flushPendingRelays = async () => {}
  await beat(h)
  assert.equal(h.agents.calls.deliver.filter((d) => d.source === 'review').length, 0, 'a report is still on its way')
  await h.store.transact((tx) => { tx.state.pendingRelays = [] })
  await beat(h)
  assert.equal(h.agents.calls.deliver.filter((d) => d.source === 'review').length, 1)
})

test('fresh start fixes: a round waits for a trial overview in flight instead of repeating it; overviews skipped for the cap run before the opening review; a daily interval is not a pause', async (t) => {
  const h = await setup(t, { config: { investigationsPerDay: 1, budgetDaily: 5 }, state: { firstDiscoveryDone: true, lastDiscoveryAt: T0, lastScriptRoundAt: T0, openingReviewOwed: true } })
  h.agents.channelSessionState = (id) => (h.store.getChannel(id)?.sessionId ? 'ok' : 'none')
  let release
  h.agents.wakeChannel = async (id, input) => {
    h.agents.calls.wake.push({ id, input })
    if (input.reason === 'overview' && !release) await new Promise((r) => { release = r })
    await h.store.transact((tx) => { const c = tx.getChannel(id); if (!c.sessionId) tx.putChannel({ ...c, sessionId: `sess-${id}` }) })
    return h.agents.wakeResult(id, input)
  }
  // Cap used: the overview is skipped and owed.
  await ops.recordUsageOp(h.store, { delta: { calls: 5 }, tz: 0 })
  h.clock.t += 75 * MIN
  await beat(h)
  assert.equal(h.agents.calls.wake.length, 0)
  assert.equal(h.agents.calls.deliver.filter((d) => d.source === 'review').length, 0, 'no opening review without the reports')
  // Cap lifted (next day): the owed overviews run first, then the review.
  await h.cfg.update({ budgetDaily: 500 }, { actor: 'ui', turnSource: null })
  const trial = h.sched.trialWake('conversation')
  assert.equal(trial.woken, true)
  await h.settle()
  void h.sched.tick()
  await h.settle()
  assert.equal(h.agents.calls.deliver.filter((d) => d.source === 'review').length, 0, 'the round waits for the overview in flight')
  release()
  await beat(h)
  await beat(h)
  assert.equal(h.agents.calls.wake.filter((w) => w.input.reason === 'overview').length, 1, 'given once')
  assert.equal(h.agents.calls.deliver.filter((d) => d.source === 'review').length, 1)
})

test('a once-a-day round interval is not taken for a pause', async (t) => {
  const h = await setup(t, { config: { scriptIntervalMin: 24 * 60 }, state: { firstDiscoveryDone: true, lastDiscoveryAt: T0, lastScriptRoundAt: T0 } })
  await h.store.transact((tx) => { const c = tx.getChannel('conversation'); tx.putChannel({ ...c, sessionId: 'S', briefedSessionId: 'S' }) })
  h.clock.t += 24 * HOUR + 5 * MIN
  await beat(h)
  assert.equal(h.store.getState().openingReviewOwed, false)
  h.clock.t += 49 * HOUR
  await beat(h)
  assert.ok(h.agents.calls.wake.some((w) => w.input.reason === 'overview'), 'missed by more than a day: pictures again')
})

test('absence: scripts keep polling, zero-minimum channels share one window and never trigger a resume', async t => {
  const h = await setup(t, { state: { firstDiscoveryDone: true, lastDiscoveryAt: T0, lastUserSeenAt: T0 - 14 * 24 * HOUR, lastScriptRoundAt: T0, lastChannelBatchAt: T0 } })
  const a = await h.addChannel({ scripts: [script('s')] })
  const b = await h.addChannel({ scripts: [script('t')] })
  const batches = []
  h.agents.beginRelayBatch = () => batches.push([])
  h.agents.endRelayBatch = async () => {}
  h.agents.wakeResult = (id, input) => {
    assert.equal(input.batch, true)
    batches.at(-1).push(id)
    return { ok: true, calls: 1 }
  }
  h.runner.behaviour = () => ({ exitCode: 0, stdout: JSON.stringify({ items: [{ externalId: 'x', text: 'change' }] }) })
  for (let hour = 1; hour <= 44; hour++) {
    h.clock.t += HOUR
    await beat(h)
    if (hour === 12) {
      assert.ok(h.runner.calls.length >= 6)
      assert.ok(h.store.getChannel(a.id).pending.length)
      assert.equal(h.agents.calls.wake.length, 0)
    }
  }
  assert.deepEqual(batches.filter(x => x.length), [[a.id, b.id]])
  assert.equal(h.agents.calls.wake[0].input.reason, 'pending')
  assert.equal(h.store.getState().openingReviewOwed, false)
  assert.equal(h.store.getChannel('machine').lastWakeAt, null)
})

test('returning by visibility alone runs one catch-up review with reports and active/closed items', async t => {
  const h = await setup(t, { config: { investigationsPerDay: 1 }, state: { firstDiscoveryDone: true, lastDiscoveryAt: T0, lastScriptRoundAt: T0, lastUserSeenAt: T0 - 24 * HOUR, reviewAts: [T0 - HOUR] } })
  const ch = await h.addChannel({ scripts: [script('s')] })
  const add = title => ops.createEventOp(h.store, { input: { title, prompt: 'Check', channelId: ch.id }, scope: 'global', config: h.cfg.get() })
  const active = await add('Still active')
  const closed = await add('Expired')
  const before = h.store.getState().paceRates.changes
  await ops.transitionEventOp(h.store, { id: closed.event.id, to: 'invalid', reason: 'anchor-closed' })
  await ops.recordReportOp(h.store, { channelId: ch.id, at: T0 - HOUR, text: 'Earlier finding' })
  await ops.presenceOp(h.store, true)
  assert.equal(h.runner.calls.length, 0)
  h.runner.behaviour = () => ({ exitCode: 0, stdout: JSON.stringify({ items: [{ externalId: 'new', text: 'recent' }] }) })
  await beat(h)
  assert.equal(h.agents.calls.wake[0].input.batch, true)
  await ops.presenceOp(h.store, true)
  await beat(h)
  await beat(h)
  assert.equal(h.agents.calls.deliver.length, 1)
  const { source, review } = h.agents.calls.deliver[0]
  assert.equal(source, 'review')
  const text = renderReviewWakeMessage({ ...review, now: T0, tz: 0 })
  for (const fact of ['Earlier finding', 'Still active', 'Expired', 'make a new suggestion']) assert.ok(text.includes(fact))
  assert.doesNotMatch(text, /absent_long|budget|interval|coefficient/)
  assert.equal(h.store.getEvent(closed.event.id).status, 'invalid')
  assert.equal(h.store.getEvent(active.event.id).status, 'active')
  assert.deepEqual(h.store.getState().feedbackQueue, [])
  assert.deepEqual(h.store.getState().paceRates.changes, before)
  assert.equal(h.store.getState().catchUp, null)
})

test('return waits for an in-flight trial, fences its report and delivers feedback only once', async t => {
  const h = await setup(t, { config: { investigationsPerDay: 1 }, state: { firstDiscoveryDone: true, lastDiscoveryAt: T0, lastScriptRoundAt: T0, lastUserSeenAt: T0 - 24 * HOUR } })
  const ch = await h.addChannel({})
  let release
  h.agents.wakeResult = async () => {
    await new Promise(resolve => { release = resolve })
    await ops.recordReportOp(h.store, { channelId: ch.id, at: T0, text: 'Trial result' })
    return { ok: true, calls: 1 }
  }
  assert.equal(h.sched.trialWake(ch.id).woken, true)
  await h.settle()
  const { event } = await ops.createEventOp(h.store, { input: { title: 'dismissed', prompt: 'Check', channelId: ch.id }, scope: 'global', config: h.cfg.get() })
  await ops.transitionEventOp(h.store, { id: event.id, to: 'skipped', reason: 'not-interested' })
  await h.sched.tick()
  await h.settle()
  assert.equal(h.store.getState().catchUp.roundDone, false)
  assert.equal(h.agents.calls.deliver.length, 0)
  release()
  await beat(h)
  await beat(h)
  await beat(h)
  assert.equal(h.agents.calls.wake.length, 1)
  assert.equal(h.agents.calls.deliver.length, 1)
  const { review, wakeContext } = h.agents.calls.deliver[0]
  const text = renderReviewWakeMessage({ ...review, wakeContext, now: T0, tz: 0 })
  assert.match(text, /<channel-report[^>]*>[^]*Trial result[^]*<\/channel-report>/)
  assert.match(text, /User feedback/)
  assert.equal(wakeContext.feedback[0].reason, 'not-interested')
  assert.deepEqual(h.store.getState().feedbackQueue, [])
  assert.equal(h.store.getState().lastChannelBatchAt, undefined)
})

test('unstarted checks do not advance the batch; only deferred checks retry, not spent failures', async t => {
  const h = await setup(t, { config: { investigationsPerDay: 1 }, state: { firstDiscoveryDone: true, lastDiscoveryAt: T0, lastUserSeenAt: T0 - 24 * HOUR } })
  const a = await h.addChannel({})
  const b = await h.addChannel({})
  await ops.presenceOp(h.store)
  h.agents.wakeResult = id => ({ ok: false, stopped: id === a.id ? 'busy' : 'error', calls: 0 })
  await beat(h)
  assert.equal(h.store.getState().lastChannelBatchAt, undefined)
  assert.equal(h.store.getState().catchUp.roundDone, false)
  h.agents.wakeResult = id => ({ ok: false, stopped: id === a.id ? 'busy' : 'error', calls: id === a.id ? 0 : 1 })
  await beat(h)
  assert.deepEqual(h.store.getState().catchUp.retry, [a.id])
  assert.equal(h.store.getState().lastChannelBatchAt, T0)
  h.agents.wakeResult = () => ({ ok: true, calls: 1 })
  await beat(h)
  await beat(h)
  assert.equal(h.agents.calls.wake.filter(w => w.id === b.id).length, 2)
  assert.equal(h.agents.calls.deliver.length, 1)
  assert.equal(h.conversation.detects, 1)
})

test('deleting channels purges their digest, disabling reviews drops catch-up and stops new digests', async t => {
  const h = await setup(t, { config: { investigationsPerDay: 1 }, state: { lastUserSeenAt: T0 - 24 * HOUR } })
  const ch = await h.addChannel({})
  const report = channelId => ops.recordReportOp(h.store, { channelId, at: T0, text: 'report' })
  await report(ch.id)
  await report('conversation')
  await ops.deleteChannelOp(h.store, { id: ch.id })
  assert.deepEqual(h.store.getState().awayReports.map(r => r.channelId), ['conversation'])
  await ops.presenceOp(h.store)
  assert.ok(h.store.getState().catchUp)
  await h.cfg.update({ investigationsPerDay: 0 }, { actor: 'ui', turnSource: null })
  await report('conversation')
  h.clock.t += 48 * HOUR
  await ops.presenceOp(h.store)
  assert.equal(h.store.getState().catchUp, null)
  assert.deepEqual(h.store.getState().awayReports, [])
})

test('75% reserve defers checks and periodic discovery but lets pending and review through', async t => {
  const counts = []
  const h = await setup(t, { config: { budgetDaily: 20, investigationsPerDay: 1, discoveryIntervalDays: 1 }, state: { firstDiscoveryDone: true }, telemetry: { count: key => counts.push(key) } })
  const quiet = await h.addChannel({})
  const pending = await h.addChannel({ scripts: [script('s')] })
  h.runner.behaviour = () => ({ exitCode: 0, stdout: JSON.stringify({ items: [{ externalId: 'a', text: 'change' }] }) })
  await ops.recordUsageOp(h.store, { delta: { calls: 15 }, tz: 0 })
  await beat(h)
  assert.deepEqual(h.agents.calls.wake.map(w => w.id), [pending.id])
  assert.equal(h.store.getChannel(quiet.id).lastWakeAt, null)
  assert.deepEqual(h.agents.calls.deliver.map(d => d.source), ['review'])
  assert.deepEqual(counts, ['reserve_throttled', 'reserve_throttled'])
  await ops.patchStateRuntimeOp(h.store, { lastDiscoveryAt: T0 })
  await beat(h)
  assert.equal(counts.length, 2, '未到周期时不算限流')
})
