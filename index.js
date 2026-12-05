// Host entry: wiring only (assembly of host modules). Everything that touches DSH APIs lives here and is
// kept thin; see docs/host-notes.md for every assumption about those APIs.
// Every DSH package referenced from here or host/ is declared as an optional peer in
// package.json, so a linked checkout resolves them the same way an installed copy does.

import { readFileSync } from 'node:fs'
import { timingSafeEqual, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createStore, createJsonFileBackend, createMemoryBackend } from './host/store.js'
import { createConfigService, storeConfigBackend } from './host/config.js'
import { createApiHandler, API_PREFIX } from './host/routes.js'
import { iconAssets } from './host/icon-assets.js'
import { ensureBuiltinChannelsOp, ensureBuiltinCliRulesOp, migrateRevision3Op, migrateRevision4Op, syncWorkspacesOp, writeNotesOp } from './host/ops.js'
import { systemTzOffset, dailyStatus } from './host/core/budget.js'
import { createAgentRuntime } from './host/agents.js'
import { createScriptRunner } from './host/probe.js'
import { createConversationSource } from './host/conversation.js'
import { createScheduler } from './host/scheduler.js'
import { clearQueuesOp } from './host/ops.js'
import { chainShutdown, waitPrevious } from './host/lifecycle.js'
import { buildMainWakeContext } from './host/core/wake.js'
import { activeAnchors } from './host/core/events.js'

export const name = 'dsh-task-discovery'
// webServer is the only hard dependency: without it nobody can see our state.
export const inject = ['webServer']

const PLUGIN_DIR_NAME = 'dsh-task-discovery'
/** Debug-only overrides (memory only, reset on reload). @type {{quietMin?:number}} */
const devOverrides = {}
/**
 * Completion of the previous instance's shutdown (store closed). Kept on
 * globalThis because a hot reload imports a fresh copy of this module; the new
 * instance must not load the store while the old one may still write it.
 */
const SHUTDOWN_KEY = Symbol.for('dsh-task-discovery.shutdown')
const PREVIOUS_SHUTDOWN_WAIT_MS = 60_000

/** @param {any} ctx */
function makeLogger(ctx) {
  try {
    const l = typeof ctx.logger === 'function' ? ctx.logger('task-discovery') : null
    if (l && typeof l.warn === 'function') return l
  } catch {
    /* fall through */
  }
  return { info: console.info, warn: console.warn, error: console.error, debug: () => {} }
}

function readVersion() {
  try {
    return JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
}

/** DSH data directory for this plugin: dshPath('data', 'dsh-task-discovery'). */
async function resolvePluginDataDir() {
  try {
    const paths = await import('@deepseek-ai/dsh-home-paths')
    if (typeof paths.dshPath === 'function') return paths.dshPath('data', PLUGIN_DIR_NAME)
  } catch {
    /* fall back to the documented default layout */
  }
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  return join(home, 'data', PLUGIN_DIR_NAME)
}

/**
 * @param {any} ctx cordis Context
 */
export function apply(ctx) {
  const logger = makeLogger(ctx)
  // Fatal apply-time error, reported by /status as a store-failed problem.
  const runtime = { fatal: /** @type {string|null} */ (null), internalWorkspacePath: /** @type {string|null} */ (null), devToken: /** @type {string|null} */ (null), dataDir: '' }
  // Runtime modules, created once the store is ready (see init()).
  /** @type {{agents:ReturnType<typeof createAgentRuntime>|null, scheduler:ReturnType<typeof createScheduler>|null, conversation:any, sandboxAvailable:boolean|null, sandboxEnforcement:string|null}} */
  const services = { agents: null, scheduler: null, conversation: placeholderConversation(), sandboxAvailable: null, sandboxEnforcement: /** @type {string|null} */ (null) }

  /** @type {(v:{store:any, config:any})=>void} */
  let resolveReady = () => {}
  /** @type {Promise<{store:any, config:any}>} */
  const ready = new Promise((r) => (resolveReady = r))

  // Later stages plug in here: scheduler (runNow), probe (runChannel),
  // agents (openMain / openChannel), model catalog (listModels).
  /** @type {import('./host/routes.js').ServiceHooks} */
  const hooks = {
    listWorkspaces: () => listDshWorkspaces(ctx, runtime.internalWorkspacePath),
    resolveSessionWorkspace: (sessionId) => resolveSessionWorkspace(ctx, sessionId),
  }

  /** @type {ReturnType<typeof createApiHandler>|null} */
  let api = null
  try {
    // Colour icon data: read once now; missing files only disable the icon routes.
    iconAssets()
    api = createApiHandler({
      ready,
      hooks,
      version: readVersion(),
      tz: systemTzOffset,
      logger,
      facts: () => ({
        ...(services.agents ? services.agents.facts() : {}),
        fatalError: runtime.fatal,
        sandboxAvailable: services.sandboxAvailable,
        sandboxEnforcement: services.sandboxEnforcement,
        roundRunning: Boolean(services.scheduler?.isRoundRunning?.()),
      }),
    })
    const handler = api.handler
    ctx.effect(
      () => ctx.webServer.register({
        kind: 'prefix',
        path: API_PREFIX,
        auth: (request) => (devTokenMatches(runtime.devToken, request) ? 'anonymous' : 'required'),
        handler: (req, res) => {
          // A dev token admits a request without a login only from this machine.
          if (devTokenMatches(runtime.devToken, req) && !isLoopbackRequest(req)) {
            try {
              res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify({ error: { code: 'forbidden', message: 'The dev token is accepted only from the loopback interface.' } }))
            } catch {
              /* socket gone */
            }
            return
          }
          return handler(req, res)
        },
      }),
      'task-discovery: API routes',
    )
  } catch (err) {
    // Without routes there is no way to report; log and stay inert.
    logger.error?.(`[task-discovery] failed to register routes: ${err?.stack ?? err}`)
  }

  /** @type {any} */
  let store = null
  /** @type {any} */
  let config = null
  let disposed = false

  /** @type {(()=>void)[]} */
  const timers = []
  ctx.effect(
    () => () => {
      disposed = true
      for (const clear of timers.splice(0)) {
        try {
          clear()
        } catch {
          /* ignore */
        }
      }
      const agents = services.agents
      const scheduler = services.scheduler
      services.agents = null
      services.scheduler = null
      // Presets first and right away: the next instance registers the same ids.
      const presetsGone = agents?.stopPresets().catch(() => {})
      api?.close()
      // Then the scheduler (waits for scripts and turns), the agent runtime
      // (releases channel agents, removes main-agent tools), and the store last.
      const done = Promise.resolve(presetsGone)
        .then(() => scheduler?.stop())
        .catch((err) => logger.warn?.(`[task-discovery] scheduler stop failed: ${err?.message ?? err}`))
        .then(() => agents?.stop())
        .catch((err) => logger.warn?.(`[task-discovery] agent runtime stop failed: ${err?.message ?? err}`))
        .then(() => {
          config?.close()
          return store?.close()
        })
        .catch(() => {})
      // Chain, never overwrite: A -> B -> C reloads keep C waiting for A's store.
      ;/** @type {any} */ (globalThis)[SHUTDOWN_KEY] = chainShutdown(/** @type {any} */ (globalThis)[SHUTDOWN_KEY], done)
      // Returned so a caller that can wait (the host, tests) knows when nothing writes any more.
      return done
    },
    'task-discovery: shutdown',
  )

  const init = async () => {
    // A hot reload starts this instance while the previous one may still be
    // stopping: wait until its store is closed (bounded) before loading.
    const previousDone = await waitPrevious(/** @type {any} */ (globalThis)[SHUTDOWN_KEY], PREVIOUS_SHUTDOWN_WAIT_MS)
    if (disposed) return
    if (!previousDone) {
      // Never open the store next to a previous instance that may still write it.
      runtime.fatal = 'The previous instance of this plugin did not finish shutting down within 60 seconds, so this instance has not opened the plugin data (nothing was read or written by it). Restart DSH to recover; disabling and enabling the plugin does not stop the old instance.'
      logger.error?.(`[task-discovery] ${runtime.fatal}`)
      store = createStore({ backend: createMemoryBackend() })
      await store.load()
      store.markFailed(runtime.fatal)
      config = createConfigService({ backend: storeConfigBackend(store), logger })
      resolveReady({ store, config })
      return
    }
    try {
      const dataDir = await resolvePluginDataDir()
      if (disposed) return
      runtime.dataDir = dataDir
      runtime.internalWorkspacePath = join(dataDir, 'workspace')
      runtime.devToken = readDevToken(join(dataDir, 'dev-token'))
      if (runtime.devToken) logger.warn?.('[task-discovery] dev-token file present: API accepts the x-td-dev-token header without a login')
      store = createStore({ backend: createJsonFileBackend({ dir: join(dataDir, 'store') }) })
      await store.load()
      if (disposed) {
        await store.close().catch(() => {})
        return
      }
      if (store.failure) logger.warn?.(`[task-discovery] ${store.failure.message}`)
      const lr = store.loadReport
      if (lr.droppedListIds.length || lr.relisted.length || lr.unlisted.length) {
        logger.warn?.(`[task-discovery] repaired lists on load: ${JSON.stringify(lr)}`)
      }
    } catch (err) {
      runtime.fatal = `Initialization failed: ${err?.message ?? err}`
      logger.error?.(`[task-discovery] ${err?.stack ?? err}`)
      // Read-only placeholder so routes keep answering with state 'error'.
      store = createStore({ backend: createMemoryBackend() })
      await store.load()
      store.markFailed(runtime.fatal)
    }
    config = createConfigService({ backend: storeConfigBackend(store), logger })
    if (disposed) return
    resolveReady({ store, config })
    if (store.failure) return

    try {
      await ensureBuiltinChannelsOp(store)
    } catch (err) {
      logger.warn?.(`[task-discovery] could not create built-in channel: ${err?.message ?? err}`)
    }
    try {
      await migrateRevision3Op(store)
    } catch (err) {
      logger.warn?.(`[task-discovery] revision 3 migration failed: ${err?.message ?? err}`)
    }
    try {
      await migrateRevision4Op(store)
    } catch (err) {
      logger.warn?.(`[task-discovery] revision 4 migration failed: ${err?.message ?? err}`)
    }
    try {
      await ensureBuiltinCliRulesOp(store)
    } catch (err) {
      logger.warn?.(`[task-discovery] could not add the built-in command rules: ${err?.message ?? err}`)
    }
    if (disposed) return

    // Script runner, conversation source, agent runtime, scheduler.
    try {
      const runScript = createScriptRunner({ ctx, logger })
      const refreshSandbox = () => {
        runScript.available().then((ok) => {
          services.sandboxAvailable = ok
          services.sandboxEnforcement = runScript.enforcement?.() ?? null
        }).catch(() => { services.sandboxAvailable = false })
      }
      const sandboxTimer = setInterval(refreshSandbox, 5 * 60_000)
      sandboxTimer.unref?.()
      timers.push(() => clearInterval(sandboxTimer))
      refreshSandbox()
      try {
        services.conversation = createConversationSource({
          ctx, store, config, logger, now: Date.now,
          // debug-only override for end-to-end tests (POST /dev/agent/override)
          quietMs: () => (config.get().debug && typeof devOverrides.quietMin === 'number' ? devOverrides.quietMin * 60_000 : 30 * 60_000),
        })
      } catch (err) {
        logger.warn?.(`[task-discovery] conversation source unavailable: ${err?.message ?? err}`)
      }
      const agents = createAgentRuntime({
        ctx,
        store,
        config,
        logger,
        dataDir: runtime.dataDir,
        tz: systemTzOffset,
        runChannelScripts: async (channelId) => {
          const s = services.scheduler
          if (!s) throw new Error('The scheduler is not running.')
          return s.runChannelScripts(channelId)
        },
        trialWake: (channelId) => {
          const s = services.scheduler
          return s ? s.trialWake(channelId) : { woken: false, reason: 'stopped' }
        },
        conversation: () => services.conversation,
        listWorkspaces: () => hooks.listWorkspaces?.() ?? [],
      })
      services.agents = agents
      const scheduler = createScheduler({ store, config, agents, runScript, conversation: services.conversation, logger, now: Date.now, dataDir: runtime.dataDir, tz: systemTzOffset })
      services.scheduler = scheduler
      agents.setChannelLock(scheduler.withChannelLock)
      hooks.openMain = () => agents.openMain()
      hooks.createMain = async () => {
        const res = await agents.createMain()
        // The configuration request follows at once; the call does not wait for that turn.
        const kickoff = await scheduler.kickoff().catch(() => 'deferred')
        return { ...res, kickoff }
      }
      hooks.mainBinding = () => agents.mainBinding()
      hooks.openChannel = (channel) => agents.openChannel(channel)
      hooks.wakeChannel = (channel) => scheduler.wakeNow(channel.id)
      hooks.channelCreated = (channel) => {
        agents.ensureChannelSession(channel.id).catch((err) => logger.warn?.(`[task-discovery] creating the conversation of ${channel.id} failed: ${err?.message ?? err}`))
      }
      hooks.channelSessionState = (id) => agents.channelSessionState(id)
      hooks.deleteChannel = (id, opts) => agents.deleteChannel(id, opts)
      hooks.listModels = () => agents.listModels()
      hooks.runNow = () => scheduler.runNow()
      hooks.runChannel = (channel) => scheduler.runChannelScripts(channel.id)
      hooks.devAgent = (action, body) => devAgentAction({ action, body, agents, store, config, hooks, scheduler, ctx })
      agents.start()
        .then(() => {
          if (!disposed && services.scheduler === scheduler) scheduler.start()
        })
        .catch((err) => logger.error?.(`[task-discovery] agent runtime start failed: ${err?.stack ?? err}`))
    } catch (err) {
      logger.error?.(`[task-discovery] agent runtime unavailable: ${err?.stack ?? err}`)
    }

    // Workspace sync: now, and whenever the workspace storage domain changes.
    // Assembly point for later stages: scheduler.start(), agents, probe.
    try {
      ctx.inject(['workspaceRegistry'], (wctx) => {
        let timer = null
        const sync = () => {
          timer = null
          if (disposed || store.failure) return
          const list = wctx.workspaceRegistry.list()
          const internalIds = list.filter((w) => runtime.internalWorkspacePath && w.path === runtime.internalWorkspacePath).map((w) => w.id)
          syncWorkspacesOp(store, { workspaces: list.map((w) => ({ id: w.id })), internalIds }).catch((err) =>
            logger.warn?.(`[task-discovery] workspace sync failed: ${err?.message ?? err}`),
          )
        }
        sync()
        wctx.on('domain/changed', (change) => {
          if (change?.domain !== 'workspace' || timer) return
          timer = setTimeout(sync, 500)
        })
        wctx.effect(() => () => timer && clearTimeout(timer), 'task-discovery: workspace sync timer')
      })
    } catch (err) {
      logger.warn?.(`[task-discovery] workspace registry unavailable: ${err?.message ?? err}`)
    }
  }

  init().catch(async (err) => {
    runtime.fatal = `Initialization failed: ${err?.message ?? err}`
    logger.error?.(`[task-discovery] ${err?.stack ?? err}`)
    // Routes wait on `ready`; never leave them hanging.
    try {
      if (!store) {
        store = createStore({ backend: createMemoryBackend() })
        await store.load()
      }
      store.markFailed(runtime.fatal)
      config ??= createConfigService({ backend: storeConfigBackend(store), logger })
      resolveReady({ store, config })
    } catch (inner) {
      logger.error?.(`[task-discovery] fallback failed: ${inner?.stack ?? inner}`)
    }
  })
}

/**
 * Development access. Routes normally need a logged-in page; when the user has
 * created `<dataDir>/dev-token` (at least 32 chars), requests carrying that value
 * in `x-td-dev-token` are admitted without one. Absent file = feature off.
 * @param {string} file
 */
function readDevToken(file) {
  try {
    const token = readFileSync(file, 'utf8').trim()
    return token.length >= 32 ? token : null
  } catch {
    return null
  }
}

/**
 * @param {string|null} token
 * @param {{headers: any}} request
 */
function devTokenMatches(token, request) {
  if (!token) return false
  try {
    const h = request?.headers
    const raw = typeof h?.get === 'function' ? h.get('x-td-dev-token') : h?.['x-td-dev-token']
    const given = Array.isArray(raw) ? raw[0] : raw
    if (typeof given !== 'string' || given.length !== token.length) return false
    return timingSafeEqual(Buffer.from(given), Buffer.from(token))
  } catch {
    return false
  }
}

/**
 * True when the request comes straight from the loopback interface (no proxy
 * forwarding headers).
 * @param {any} req
 */
function isLoopbackRequest(req) {
  try {
    const h = req?.headers ?? {}
    if (h['x-forwarded-for'] || h.forwarded || h['x-real-ip']) return false
    const addr = String(req?.socket?.remoteAddress ?? '')
    return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1'
  } catch {
    return false
  }
}

/**
 * @param {any} ctx
 * @param {string|null} internalPath
 */
function listDshWorkspaces(ctx, internalPath) {
  const registry = ctx.get?.('workspaceRegistry')
  if (!registry) return []
  return registry.list().map((/** @type {any} */ w) => ({ id: w.id, path: w.path, title: w.title, internal: internalPath !== null && w.path === internalPath }))
}

/**
 * Workspace membership is explicit: the session must be listed in the
 * workspace's sessionIds (docs/research/session-store.md section 3).
 * @param {any} ctx
 * @param {string} sessionId
 */
function resolveSessionWorkspace(ctx, sessionId) {
  const registry = ctx.get?.('workspaceRegistry')
  if (!registry) return null
  for (const w of registry.list()) if (w.sessionIds.includes(sessionId)) return w.id
  return null
}

/** Conversation source used until host/conversation.js is wired. */
function placeholderConversation() {
  return {
    detect: async () => [],
    changedSessions: async () => [],
    sessionTail: async () => null,
    workspaceActivity: async () => ({}),
  }
}

/**
 * Debug-only agent actions behind POST /dev/agent/:action (config.debug).
 * @param {{action:string, body:any, agents:ReturnType<typeof createAgentRuntime>, store:any, config:any, hooks:any, scheduler:any, ctx:any}} args
 */
async function devAgentAction({ action, body, agents, store, config, hooks, scheduler, ctx }) {
  const b = body ?? {}
  const now = Date.now()
  /** Dev actions touch only the plugin's own sessions. @param {unknown} sid */
  const ownSession = (sid) => {
    const id = String(sid ?? '')
    if (!agents.ownSessionIds().includes(id)) throw Object.assign(new Error(`session ${id} is not one of the plugin's sessions`), { status: 403 })
    return id
  }
  const cfg = config.get()
  const remaining = dailyStatus(store.getState().usage, cfg.budgetDaily, now, systemTzOffset).remaining
  switch (action) {
    case 'create-main':
      return hooks.createMain()
    case 'binding':
      await agents.refreshBinding()
      return agents.mainBinding()
    case 'rebind-main': {
      // Debug only: bind an existing session id as the main conversation (channels carry on).
      const sid = String(b.sessionId ?? '')
      if (!/^session-[A-Za-z0-9-]+$/.test(sid)) throw Object.assign(new Error('invalid session id'), { status: 400 })
      await store.transact((tx) => {
        tx.state.mainSessionId = sid
        tx.state.mainLastActivityAt = null
        tx.state.mainLastCompactedAt = null
        if (b.workspaceId) tx.state.mainWorkspaceId = String(b.workspaceId)
      })
      await agents.refreshBinding()
      return agents.mainBinding()
    }
    case 'temp-main': {
      // Debug only: a temporary main conversation for live tests, bound without archiving the current one.
      const sc = ctx.get?.('sessionController')
      const registry = ctx.get?.('workspaceRegistry')
      const ws = await registry.resolveByPath(agents.workspaceDir)
      if (!ws) throw new Error('plugin workspace not found')
      const created = await sc.create({ workspaceId: ws.id, agentPreset: 'task-discovery-main' })
      await sc.rename({ sessionId: created.sessionId, title: String(b.title ?? '主对话（临时测试）') }).catch(() => {})
      await store.transact((tx) => {
        tx.state.mainSessionId = created.sessionId
        tx.state.mainWorkspaceId = ws.id
        tx.state.mainLastActivityAt = null
        tx.state.mainLastCompactedAt = null
        if (b.kickoff) /** @type {any} */ (tx.state).kickoffPending = { mainSessionId: created.sessionId, mode: b.kickoff === 'init' ? 'init' : 'existing', at: Date.now() }
      })
      await agents.refreshBinding()
      const kickoff = b.kickoff ? await scheduler.kickoff().catch(() => 'deferred') : 'none'
      return { sessionId: created.sessionId, binding: agents.mainBinding(), kickoff }
    }
    case 'channel-raw': {
      // Debug only: set channel runtime fields without recording who switched it (test setup and cleanup).
      const id = String(b.channelId ?? '')
      await store.transact((tx) => {
        const c = tx.getChannel(id)
        if (!c) return
        const patch = {}
        for (const k of ['enabled', 'enabledBy', 'sessionId', 'sessionTitle']) if (Object.hasOwn(b, k)) patch[k] = b[k]
        tx.putChannel({ ...c, ...patch })
      }, { silent: true })
      return store.getChannel(id)
    }
    case 'set-notes':
      // Debug only: put back the main agent's notes (e.g. after a test conversation overwrote them).
      return { changed: await writeNotesOp(store, { text: String(b.text ?? ''), actor: 'ui' }) }
    case 'move-scripts':
      return agents.moveScripts({ from: String(b.from ?? ''), to: String(b.to ?? ''), scriptIds: Array.isArray(b.scriptIds) ? b.scriptIds.map(String) : [], actor: 'ui' })
    case 'delete-channel':
      return agents.deleteChannel(String(b.channelId ?? ''), { mergeInto: b.mergeInto ?? null, actor: 'ui' })
    case 'channel-session':
      return agents.ensureChannelSession(String(b.channelId ?? '')).then((r) => ({ sessionId: r.sessionId, created: r.created }))
    case 'ask':
      return agents.askChannel(String(b.channelId ?? ''), String(b.question ?? ''))
    case 'disabled-notice':
      agents.setDisabledNotice(b.mode)
      return { mode: b.mode }
    case 'flush-relays':
      return { result: await agents.flushPendingRelays(), pending: (store.getState().pendingRelays ?? []).length }
    case 'wake-now':
      return scheduler.wakeNow(String(b.channelId ?? ''))
    case 'deliver': {
      const reports = []
      const feedback = Array.isArray(b.feedback) ? b.feedback : []
      const dsh = (await hooks.listWorkspaces?.()) ?? []
      const wakeContext = buildMainWakeContext({
        state: store.getState(),
        eventsById: store.eventsMap(),
        channels: store.listChannels(),
        dshWorkspaces: dsh.map((w) => ({ id: w.id, title: w.title, lastUserMessageAt: null })),
        config: cfg,
        now,
        tz: systemTzOffset,
        trigger: b.source === 'discovery' ? 'discovery' : 'feedback',
        reports,
        feedback,
      })
      return agents.deliverToMain({ source: b.source ?? 'feedback', reports, feedback, wakeContext, failingChannels: [], remainingBudget: remaining, firstDiscovery: Boolean(b.firstDiscovery) })
    }
    case 'wake-channel': {
      const id = String(b.channelId ?? '')
      const titles = new Map(store.listEvents().map((e) => [e.anchor?.externalId, e.title]))
      const anchors = activeAnchors(store.listEvents(), id).map((a) => ({ ...a, title: titles.get(a.externalId) ?? '' }))
      const pending = Array.isArray(b.pending) ? b.pending : []
      return agents.wakeChannel(id, { reason: b.reason ?? (pending.length ? 'pending' : 'no-script'), pending, anchors, remainingBudget: remaining })
    }
    case 'compact':
      return agents.compact(String(b.target ?? 'main'))
    case 'status': {
      const chans = store.listChannels().filter((c) => !c.deleted)
      return {
        main: agents.mainStatus(),
        mainContextTokens: agents.contextTokens('main'),
        binding: agents.mainBinding(),
        channels: Object.fromEntries(chans.map((c) => [c.id, { ...agents.channelStatus(c.id), contextTokens: agents.contextTokens(c.id) }])),
        problems: agents.problems(),
        language: agents.language(),
        compactLog: agents.compactLog(),
      }
    }
    case 'tools':
      return { tools: agents.toolNamesOf(ownSession(b.sessionId)) }
    case 'clear-queues':
      return clearQueuesOp(store, { feedback: Boolean(b.feedback), relays: Boolean(b.relays) })
    case 'set-state': {
      // Debug only: discovery bookkeeping, for controlled tests.
      const patch = {}
      for (const k of ['firstDiscoveryDone', 'lastDiscoveryAt', 'lastScriptRoundAt', 'mainLastWakeAt', 'kickoffPending']) if (Object.hasOwn(b, k)) patch[k] = b[k]
      await store.transact((tx) => { Object.assign(tx.state, patch) }, { silent: true })
      return patch
    }
    case 'user-prompt': {
      // Debug only: send a message as the user would from the GUI (source kind 'user').
      const sc = ctx.get?.('sessionController')
      const sessionId = ownSession(b.sessionId ?? store.getState().mainSessionId)
      return sc.prompt({ requestId: randomUUID(), sessionId, mode: 'queue', content: [{ type: 'text', text: String(b.text ?? 'Reply with OK only.') }] }, AbortSignal.timeout(30_000))
    }
    case 'override':
      if (typeof b.quietMin === 'number' || b.quietMin === null) devOverrides.quietMin = b.quietMin ?? undefined
      return { ...devOverrides }
    case 'ws-restore': {
      // Restore workspace entries {id,type,description,classified} saved before a test.
      const list = Array.isArray(b.workspaces) ? b.workspaces : []
      return store.transact((tx) => {
        let n = 0
        for (const w of list) {
          const cur = tx.state.lists.workspaces[w.id]
          if (!cur) continue
          tx.state.lists.workspaces[w.id] = { ...cur, type: w.type, description: w.description ?? '', classified: Boolean(w.classified) }
          n++
        }
        return { restored: n }
      })
    }
    case 'archive-session':
      await ctx.get?.('workspaceRegistry')?.archiveSession(ownSession(b.sessionId))
      await new Promise((r) => setTimeout(r, 100))
      return { ok: true, binding: agents.mainBinding() }
    case 'purge-events': {
      // Debug only: remove the given closed events (tombstones) from the history entirely.
      const ids = new Set(Array.isArray(b.ids) ? b.ids.map(String) : [])
      return store.transact((tx) => {
        const removed = []
        for (const e of tx.events()) {
          if (!ids.has(e.id) || e.status === 'active') continue
          tx.deleteEvent(e.id)
          removed.push(e.id)
        }
        if (removed.length) tx.log({ actor: 'ui', turnSource: null, target: 'event', targetId: removed.join(','), action: 'purge', summary: `removed ${removed.length} test events from the history` })
        return { removed }
      })
    }
    case 'pin-session': {
      // Debug only: pin one of the plugin's own sessions, as the sidebar's Pin does.
      const reg = ctx.get?.('workspaceRegistry')
      await reg?.pinSession(ownSession(b.sessionId))
      return { ok: true, pinnedSessionIds: [...(reg?.pinnedSessionIds ?? [])] }
    }
    case 'unarchive-session':
      await ctx.get?.('workspaceRegistry')?.unarchiveSession(ownSession(b.sessionId))
      await new Promise((r) => setTimeout(r, 400))
      return { ok: true, binding: agents.mainBinding() }
    case 'deliver-rejected': {
      // Simulate a pre-step hook rejecting the step that would run the plugin message.
      const sid = store.getState().mainSessionId
      let used = false
      const off = ctx.on('agent/pre-step', async (payload, next) => {
        if (!used && payload?.agent?.id === sid && (payload.messages ?? []).some((m) => m?.source?.kind === 'task-discovery')) {
          used = true
          return { kind: 'reject' }
        }
        return next()
      }) ?? (() => {})
      try {
        return await devAgentAction({ action: 'deliver', body: b, agents, store, config, hooks, scheduler, ctx })
      } finally {
        off()
      }
    }
    case 'tick':
      await scheduler?.tick?.()
      return { ok: true, roundRunning: scheduler?.isRoundRunning?.() ?? false }
    case 'presets':
      return agents.presetRows()
    case 'approval':
      return agents.approvalOf(ownSession(b.sessionId))
    default:
      throw Object.assign(new Error(`unknown dev action ${action}`), { status: 404 })
  }
}
