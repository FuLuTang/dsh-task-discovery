// Agent runtime (CONTRACT section 7, `createAgentRuntime`), revision 4: the
// plugin's main agent is an ordinary, user-visible DSH session in the plugin
// workspace, created only when the user asks (POST /main/create); every channel
// is exactly one more ordinary conversation in that workspace. Owns preset
// registration, the main binding state (frozen while it is missing), channel
// conversations (creation, waking, questions, deletion, the disabled-channel
// stop), relaying each channel turn to the main conversation, per-session
// tools and prompt text, usage accounting, the runaway guard, approval
// switching for turns nobody watches, model sync and compaction of the main
// conversation.
//
// Robustness rule: nothing here may take the host down. Every listener, timer
// callback and tool body catches; every returned promise settles; failures
// become log lines, problems or WakeResult errors.

import { copyFile, mkdir, realpath, rm, stat } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { dirname, isAbsolute, join, relative, resolve as resolvePath, sep } from 'node:path'
import * as ops from './ops.js'
import { dailyStatus, localDateKey, systemTzOffset } from './core/budget.js'
import { buildMainWakeContext, renderBudgetContext, renderStandingContext } from './core/wake.js'
import { createPresetManager, MAIN_PRESET_ID, CHANNEL_PRESET_ID } from './presets.js'
import { createModelCatalog } from './models.js'
import {
  CHANNEL_ROLE_SECTION, MAIN_ROLE_SECTION, MESSAGE_SOURCE_KIND, WRAP_UP_NOTICE,
  relaySummary, renderChannelAskMessage, renderChannelInstructions, renderChannelWakeMessage, renderMainWakeMessage, renderMainContext,
  renderRelayMessage, renderSourcesContext, resolveOutputLanguage, languageName, renderInvestigationWakeMessage,
} from './prompts.js'
import { createRelayCollector, turnTextsFromLog, PLUGIN_STOP_REASONS } from './relay.js'
import { createStateGuard, declaresMarkRead } from './state-guard.js'
import { labels } from './labels.js'
import { compactionDecision } from './core/due.js'
import { activeRules } from './core/cli-allow.js'
import { missingHowToUse } from './core/reminders.js'
import { busyResult, channelToolFilter, isOwnerMessage, lastUserMessageTime, newTurnMeter, turnSourceOf, usageDelta, wakeResult } from './turns.js'
import { mainToolSpecs, MAIN_TOOL_NAMES } from './tools-main.js'
import { leadAddTool, nothingNewTool, sessionReadTools } from './tools-channel.js'
import { INVESTIGATOR_ROLE_SECTION, REPORT_TOOL_NAME, investigationGuard, investigationReportTool, investigationTitle, leadResultText, leadStatusOf, renderInvestigationMessage } from './investigate.js'
import { createTurnTracker, createHeaderIndex, openTurnFromLog, MAX_DEPTH } from './turn-tracker.js'

export { MAIN_PRESET_ID, CHANNEL_PRESET_ID }

const GUARD_TICK_MS = 15_000
const END_GRACE_MS = 60_000
const IDLE_WAIT_MS = 15_000
const COMPACT_TIMEOUT_MS = 10 * 60_000
const BINDING_RECHECK_MS = 60_000
const STANDING_DEBOUNCE_MS = 1_000
/** How long stop() waits for channel conversations being created. */
const STOP_CREATION_WAIT_MS = 15_000
/** Inbox items that are context for the next step, not input: they do not make an idle agent busy. */
const CONTEXT_SOURCE_KINDS = new Set(['working-directory', 'runtime-context', 'time-context', 'task-discovery'])
/** Tools only the main conversation has (its preset or the plugin): never offered to channels. */
export const MAIN_ONLY_TOOL_RE = /^(td_|schedule_)/
/** Characters of channel reports per message when queued reports are delivered. */
const RELAY_BATCH_CHARS = 32_000
/** DSH module exports the runtime cannot work without (checked once at start). */
const REQUIRED_MODULES = ['defineTool', 'AgentToolRegistry', 'createUserMessage', 'extractTextContent', 'setApprovalPolicy', 'setSandboxMode']
/** DSH services the runtime cannot work without (checked once at start). */
const REQUIRED_SERVICES = ['agents', 'tools', 'sessionController', 'sessionPersistence', 'workspaceRegistry', 'approval', 'sandboxPolicy', 'agentPresets', 'workingDirectory', 'systemPrompt']

/**
 * @typedef {import('./turns.js').TurnMeter} TurnMeter
 * @typedef {ReturnType<typeof wakeResult>} WakeResult
 * @typedef {'ok'|'never-created'|'archived'|'workspace-missing'|'log-missing'} MainState
 */

/**
 * @typedef {object} AgentRuntimeDeps
 * @property {any} ctx cordis context of the plugin
 * @property {import('./store.js').Store} store
 * @property {import('./config.js').ConfigService} config
 * @property {{info?:Function, warn?:Function, error?:Function, debug?:Function}} logger
 * @property {string} dataDir plugin data directory (workspace/ lives under it)
 * @property {()=>number} [now]
 * @property {import('./core/budget.js').TzOffset} [tz]
 * @property {(channelId:string)=>Promise<unknown>} [runChannelScripts]
 * @property {(channelId:string)=>{woken:boolean, reason:string}} [trialWake] wake a channel right after its scripts ran
 * @property {any} [conversation] object, or a getter function returning one
 * @property {()=>Promise<{id:string,path:string,title:string,internal?:boolean}[]>|{id:string,path:string,title:string,internal?:boolean}[]} [listWorkspaces]
 * @property {Record<string, any>} [dshModules] replaces the dynamic imports of DSH packages (tests)
 */

/** @param {unknown} err */
const msg = (err) => String(/** @type {any} */ (err)?.message ?? err)
/** @param {unknown} err */
const codeOf = (err) => String(/** @type {any} */ (err)?.code ?? '')

/**
 * @param {Promise<any>} p
 * @param {number} ms
 */
function withTimeout(p, ms) {
  /** @type {any} */
  let timer
  return Promise.race([p, new Promise((resolve) => { timer = setTimeout(() => resolve(undefined), ms); timer.unref?.() })]).finally(() => clearTimeout(timer))
}

/**
 * Main binding state from registry facts (pure).
 * @param {{sessionId:string|null, workspaceId:string|null, archived:boolean, workspaceExists:boolean, logExists:boolean|null}} f
 * @returns {MainState}
 */
export function mainBindingState(f) {
  if (!f.sessionId) return 'never-created'
  if (f.archived) return 'archived'
  if (f.workspaceId && !f.workspaceExists) return 'workspace-missing'
  if (f.logExists === false) return 'log-missing'
  return 'ok'
}

/**
 * @param {AgentRuntimeDeps} deps
 */
export function createAgentRuntime(deps) {
  const { ctx, store, config, logger } = deps
  const now = deps.now ?? Date.now
  const tz = deps.tz ?? systemTzOffset
  const workspaceDir = join(deps.dataDir, 'workspace')
  const conversation = () => (typeof deps.conversation === 'function' ? deps.conversation() : deps.conversation)
  const runChannelScripts = deps.runChannelScripts ?? (async () => { throw new Error('Script runner is not available yet.') })

  /** A DSH service (undefined when not provided; the required ones are checked at start). @param {string} name */
  const svc = (name) => ctx.get(name)

  const presets = createPresetManager({ getPresets: () => svc('agentPresets'), logger })
  // DSH 0.3 serves the catalog from modelController.catalog(); 0.2.3 from sessionController.modelCatalog().
  const models = createModelCatalog({
    getCatalog: async () => {
      const mc = svc('modelController')
      if (mc) return mc.catalog()
      const sc = svc('sessionController')
      if (sc?.modelCatalog) return sc.modelCatalog()
      throw new Error('The model catalog is not available.')
    },
    logger,
    now,
  })

  /** Lazily imported DSH modules (all present once start() passed its check). @type {Record<string, any>} */
  const dsh = {}
  /** Why the runtime did not start (missing DSH modules or services), or null. @type {string|null} */
  let startError = null

  /** @type {(()=>void)[]} */
  const disposers = []
  /** @type {any} */
  let mainRegistry = null
  /** Per main-agent disposers (section, contexts). @type {Map<string, {agent:any, dispose:(()=>void)[]}>} */
  const armed = new Map()

  /** Calls counted but not yet written to the store. */
  let unsavedCalls = 0
  /**
   * Synchronous reservations: 'main' or 'ch:<id>' -> token. Taken before the
   * first await of a wake / compaction, released only by its owner.
   * @type {Map<string, object>}
   */
  const reserved = new Map()

  /**
   * What this runtime attached to a live channel-conversation agent, by session id.
   * @typedef {{channelId:string, sessionId:string, agent:any, dispose:(()=>void)[], restrict:(()=>void)|null, roots:(()=>void)[], ownTools:string[]}} ChannelArm
   * @type {Map<string, ChannelArm>}
   */
  const channelArms = new Map()
  /** Channel conversations being created or resumed, by channel id. @type {Map<string, Promise<any>>} */
  const sessionLocks = new Map()
  /** Pending binding re-checks (cleared on stop). @type {Set<any>} */
  const rebindTimers = new Set()
  /** Whether a channel conversation's log exists (false = gone), by session id. @type {Map<string, boolean>} */
  const sessionExists = new Map()
  /** Channel model switches that could not be applied yet (applied when the conversation next comes up). @type {Map<string, {provider:string, model:string}>} */
  const pendingModel = new Map()

  /** @type {number|null} */
  let lastUserMessageAt = null
  let started = false
  let stopped = false
  /** start() found everything it needs and registered the main tools: agents may be armed. */
  let ready = false
  /** Cached result of the asynchronous log-existence check. @type {{sessionId:string|null, exists:boolean|null}} */
  let logCheck = { sessionId: null, exists: null }
  /** Last reported binding state (to notify clients on change). @type {MainState|null} */
  let lastBinding = null
  /** Standing context text of the main agent, refreshed asynchronously. */
  let standingText = ''
  /** @type {any} */
  let standingTimer = null

  // ---------------------------------------------------------------------------
  // helpers

  const cfg = () => config.get()

  /** Host UI locale preference ('zh', 'en', ...) or null when not set / unknown. */
  function hostLocale() {
    /** @type {string|null} */
    let value = null
    try {
      for (const d of svc('settings')?.describe() ?? []) {
        const ns = String(d?.ns ?? '')
        const pref = d?.value?.preference
        if ((ns === 'locale' || ns.endsWith(':locale')) && typeof pref === 'string' && pref) value = pref
      }
    } catch {
      value = null
    }
    return value
  }

  const language = () => resolveOutputLanguage(cfg().outputLanguage, hostLocale())

  /** @param {string} channelId */
  function channelDirs(channelId) {
    const base = join(workspaceDir, 'channels', channelId)
    return { scripts: join(base, 'scripts'), state: join(base, 'state') }
  }

  /** @param {string} channelId */
  async function ensureChannelDirs(channelId) {
    const d = channelDirs(channelId)
    await mkdir(d.scripts, { recursive: true })
    await mkdir(d.state, { recursive: true })
  }

  /** Remove a channel's directory (id checked, path confined to channels/). @param {string} channelId */
  async function removeChannelDir(channelId) {
    const base = join(workspaceDir, 'channels')
    const dir = join(base, channelId)
    if (!/^[A-Za-z0-9_-]+$/.test(channelId) || !dir.startsWith(base + sep)) throw new Error(`refusing to remove ${dir}`)
    await rm(dir, { recursive: true, force: true })
  }

  /** Per-channel lock shared with the scheduler (set by index.js); identity until then. @type {<T>(id:string, fn:()=>Promise<T>)=>Promise<T>} */
  let channelLock = (_id, fn) => fn()

  const mainId = () => store.getState().mainSessionId ?? null

  /** Turn source of the main agent's current turn (for the change log). */
  function currentTurnSource() {
    const sid = mainId()
    const rec = sid ? tracker.activePluginTurn(sid) : null
    return turnSourceOf({ pluginTurnActive: Boolean(rec), wakeSource: rec?.meta?.source ?? null })
  }

  /** True only when the main session's open turn holds a message the user sent personally and no plugin turn owns it. */
  function isUserTurn() {
    const sid = mainId()
    return Boolean(sid && tracker.openTurn(sid)?.origin === 'user')
  }

  /** Today's calls including writes still in flight. */
  function todayCalls() {
    return dailyStatus(store.getState().usage, cfg().budgetDaily, now(), tz).calls + unsavedCalls
  }

  /** @param {{calls?:number,inputTokens?:number,outputTokens?:number,cacheReadTokens?:number}} delta */
  function saveUsage(delta) {
    if (store.failure) return
    const calls = delta.calls ?? 0
    unsavedCalls += calls
    ops.recordUsageOp(store, { delta, tz })
      .catch((err) => logger.warn?.(`[task-discovery] usage write failed: ${msg(err)}`))
      .finally(() => { unsavedCalls -= calls })
  }

  /** @param {string} text @param {string} [notice] */
  function userMessage(text, notice) {
    return dsh.createUserMessage({ content: [{ type: 'text', text }], source: { kind: MESSAGE_SOURCE_KIND, ...(notice ? { notice } : {}) } })
  }

  /**
   * Wrap a plain tool spec with DSH defineTool; the body never throws
   * anything but an Error carrying a short message.
   * @param {import('./tools-channel.js').ToolSpec} spec
   */
  function toDshTool(spec) {
    return dsh.defineTool({
      name: spec.name,
      description: spec.description,
      parameters: spec.parameters,
      ...(spec.timeoutMs ? { timeoutMs: spec.timeoutMs } : {}),
      output: { schema: { type: 'string' }, render: (/** @type {any} */ _args, /** @type {any} */ value) => [{ type: 'text', text: String(value) }] },
      async execute(/** @type {any} */ args, /** @type {any} */ exec) {
        try {
          return String(await spec.execute(args ?? {}, exec))
        } catch (err) {
          throw new Error(msg(err))
        }
      },
    })
  }

  /**
   * Switch an agent to the configured model. The plugin only ever selects the
   * configured model, so the `model/selection` event it causes matches the
   * settings and is not written back (see onModelSelection).
   * @param {any} agent @param {{provider:string, model:string}|null} sel
   */
  function selectModel(agent, sel) {
    if (!sel || !agent) return
    try {
      const cur = agent.model.current()
      if (cur && cur.provider === sel.provider && cur.model === sel.model) return
      agent.model.select({ provider: sel.provider, model: sel.model })
    } catch (err) {
      logger.warn?.(`[task-discovery] model selection failed: ${msg(err)}`)
    }
  }

  /** @param {string} key @returns {object|null} token, or null when taken */
  function reserve(key) {
    if (reserved.has(key)) return null
    const token = {}
    reserved.set(key, token)
    return token
  }

  /** @param {string} key @param {object|null} token */
  function release(key, token) {
    if (token && reserved.get(key) === token) reserved.delete(key)
  }

  /** Reservation key of a target ('main' or a channel id). @param {string} target */
  const keyOf = (target) => (target === 'main' ? 'main' : `ch:${target}`)

  /** Session headers, live or (for cold sessions) from the persistence listing. */
  const headers = createHeaderIndex({
    live: (sid) => {
      const h = svc('agents').get(sid)?.session.header
      return h ? { parentSession: h.parentSession ?? null, origin: h.origin ?? null, createdAt: typeof h.createdAt === 'number' ? h.createdAt : null } : undefined
    },
    list: () => svc('sessionPersistence').list(),
    now,
  })

  /** @param {string} sid @param {string} why */
  function cancelSession(sid, why) {
    try {
      // keepInbox: abort only the running turn; input other people queued survives.
      svc('agents').get(sid)?.cancel({ kind: 'hook', reason: `task-discovery: ${why}` }, { keepInbox: true })
    } catch (err) {
      logger.warn?.(`[task-discovery] cancel failed: ${msg(err)}`)
    }
  }

  /**
   * Channel whose conversation this session is (deleted channels keep no
   * session: their conversation was archived).
   * @param {string} sessionId
   */
  function channelOfSession(sessionId) {
    if (!sessionId) return undefined
    return store.listChannels().find((c) => c.sessionId === sessionId && !c.deleted)
  }

  const tracker = createTurnTracker({
    now,
    onUsage: (delta) => saveUsage(delta),
    agentOf: (sid) => svc('agents').get(sid),
    // Channel conversations are accounted per session, never as a plugin turn's descendants.
    exempt: (sid) => Boolean(channelOfSession(sid)),
    inInbox: (rec, agent) => {
      const inbox = agent?.inbox
      if (!inbox || !Array.isArray(inbox.nextTurn)) return null
      return [...inbox.nextTurn, ...(inbox.nextStep ?? [])].some((m) => Boolean(rec.messageId) && m?.id === rec.messageId)
    },
    removeFromInbox: (rec, agent) => {
      try {
        const inbox = agent?.inbox
        const m = [...(inbox?.nextTurn ?? []), ...(inbox?.nextStep ?? [])].find((x) => Boolean(rec.messageId) && x?.id === rec.messageId)
        if (m) inbox.remove?.(m.id)
      } catch (err) {
        logger.warn?.(`[task-discovery] removing the queued plugin message failed: ${msg(err)}`)
      }
    },
    todayCalls: () => todayCalls(),
    cancel: cancelSession,
    isRunning: (sid) => svc('agents').get(sid)?.status === 'running',
    onWrapUp: (rec) => {
      try {
        svc('agents').get(rec.sessionId)?.inject(userMessage(WRAP_UP_NOTICE, 'wrap-up'))
      } catch (err) {
        logger.warn?.(`[task-discovery] wrap-up notice failed: ${msg(err)}`)
      }
    },
    // turn/end is observed while the session is publishing that event; a
    // session append (such as the approval restore) must wait until it is done.
    onEnd: (rec) => {
      const t = setTimeout(() => turnEnded(rec), 0)
      t.unref?.()
    },
  })

  /**
   * After a plugin turn ended (or its message could not be sent): the caller's
   * hook, then the approval policy the plugin switched for it is put back.
   * One of the two places an approval switch is undone; the other is an agent
   * coming up (agent/created, or live at start), which covers a crash.
   * @param {import('./turn-tracker.js').PluginTurn} rec
   */
  function turnEnded(rec) {
    try {
      rec.meta?.onEnd?.(rec)
    } catch (err) {
      logger.warn?.(`[task-discovery] turn end hook failed: ${msg(err)}`)
    }
    try {
      void restorePendingApproval(svc('agents').get(rec.sessionId) ?? rec.agent)
    } catch (err) {
      logger.warn?.(`[task-discovery] restoring the approval policy failed: ${msg(err)}`)
    }
  }

  const guardConfig = () => {
    const c = cfg()
    return { budgetDaily: c.budgetDaily, guardCalls: c.guardCalls, guardMin: c.guardMin }
  }

  // ---------------------------------------------------------------------------
  // session events: usage, guard, turn end, user activity, model sync

  /** @param {any} session @param {any} event */
  function onSessionEvent(session, event) {
    try {
      const sid = session?.id
      if (!sid || !event) return
      const isMain = sid === mainId()
      const channel = isMain ? undefined : channelOfSession(sid)
      if (isMain) {
        if (event.type === 'user/message' && isOwnerMessage(event.data)) lastUserMessageAt = typeof event.time === 'number' ? event.time : now()
        if (event.type === 'turn/end' && !store.failure) ops.patchStateRuntimeOp(store, { mainLastActivityAt: now() }).catch(() => {})
      }
      if (event.type === 'model/selection' && (isMain || channel)) onModelSelection(sid, event.data, channel)
      // A channel conversation's turn the plugin did not start: metered and
      // guarded like a plugin turn unless the user opened it personally.
      if (channel && event.type === 'assistant/message' && !tracker.record(sid)) {
        const live = svc('agents').get(sid)
        if (live && !tracker.openTurn(sid)) knownOpenTurn(live)
        const open = tracker.openTurn(sid)
        if (open && open.origin !== 'user' && open.turn === event.data?.turn) {
          tracker.adopt({ sessionId: sid, agent: live ?? null, turn: open.turn, config: guardConfig(), meta: { source: 'channel', channelId: channel.id } })
        }
      }
      // The relay reads who started the turn before the tracker closes it.
      if (channel) {
        try {
          relay.onEvent(session, event)
        } catch (err) {
          logger.warn?.(`[task-discovery] collecting a channel turn failed: ${msg(err)}`)
        }
        // Automatic compaction of a channel conversation is a model call the plugin causes (unless the user's own turn triggered it).
        if (event.type === 'compaction/summary' && tracker.openTurn(sid)?.origin !== 'user') saveUsage(usageDelta(event.data?.usage))
      }
      tracker.onEvent(session, event)
      // Turns started by td_channel_ask, remembered (once admitted) past the tracker record for the relay.
      if (channel && event.type !== 'turn/end') {
        const rec = tracker.record(sid)
        if (rec?.meta?.source === 'ask' && typeof rec.turn === 'number') askTurns.set(`${sid}#${rec.turn}`, rec.meta)
      }
    } catch (err) {
      logger.warn?.(`[task-discovery] session event handling failed: ${msg(err)}`)
    }
  }

  /**
   * A model selection recorded in the main conversation or a channel
   * conversation. One that differs from the settings came from the user and is
   * written back to them (last change wins); the plugin itself only selects
   * the configured model, so its own selections end at the equality check.
   * @param {string} sid
   * @param {any} data
   * @param {import('./core/types.js').TdChannel|undefined} channel
   */
  function onModelSelection(sid, data, channel) {
    const sel = typeof data?.provider === 'string' && typeof data?.model === 'string' ? { provider: data.provider, model: data.model } : null
    if (!sel) return
    if (!channel) {
      const cur = cfg().mainModel
      if (cur && cur.provider === sel.provider && cur.model === sel.model) return
      config.update({ mainModel: sel }, { actor: 'system', turnSource: null }).catch((err) => logger.warn?.(`[task-discovery] writing back the main model failed: ${msg(err)}`))
      return
    }
    if (channel.deleted) return
    const effective = channel.model ?? cfg().channelModel
    if (effective && effective.provider === sel.provider && effective.model === sel.model) return
    ops.updateChannelOp(store, { id: channel.id, body: { model: sel }, actor: 'system' }).catch((err) => logger.warn?.(`[task-discovery] writing back the model of ${channel.id} failed: ${msg(err)}`))
  }

  /**
   * Main conversation: a turn whose admitted messages hold no message from the
   * user (a channel report, a schedule, ...) is unattended. At its
   * first step it becomes a plugin turn: metered, guarded, approval never.
   * @param {any} payload agent/pre-step payload
   */
  async function onMainPreStep(payload) {
    const agent = payload?.agent
    if (!agent || agent.id !== mainId() || stopped) return
    if (tracker.record(agent.id)) return
    const messages = Array.isArray(payload.messages) ? payload.messages : []
    if (messages.some((m) => isOwnerMessage(m))) return
    // A turn that started before this plugin instance (hot reload): judge it
    // from the log; unreadable means unknown, and unknown is left alone.
    if (!tracker.openTurn(agent.id) && !knownOpenTurn(agent)) return
    const open = tracker.openTurn(agent.id)
    if (open && open.origin === 'user') return
    const turn = typeof payload.turn === 'number' ? payload.turn : open?.turn
    if (typeof turn !== 'number') return
    // A reminder the main agent scheduled for itself (DSH schedule, source kind 'schedule') or a channel report.
    const source = messages.some((m) => m?.source?.kind === 'schedule') ? 'schedule' : 'report'
    // Its end puts the approval policy back (turnEnded).
    const rec = tracker.adopt({ sessionId: agent.id, agent, turn, config: guardConfig(), meta: { source } })
    if (!rec) return
    const prev = approvalOf(agent.session)
    if (prev === 'never') return
    // A record left by an earlier instance already holds the user's policy: keep it.
    // Otherwise the switch is persisted before it is made: a crash mid-turn must
    // not leave the user's session at never. A turn that ended during the write
    // is not switched; its record is dropped at the next restore.
    if (/** @type {any} */ (store.getState()).approvalRestore?.sessionId !== agent.id) await ops.patchStateRuntimeOp(store, { approvalRestore: { sessionId: agent.id, policy: prev } })
    if (!rec.ended) dsh.setApprovalPolicy(agent.session, 'never')
  }

  /**
   * Make the tracker aware of a turn that was already open when this plugin
   * instance started, from the session log. Returns whether it is known now.
   * @param {any} agent
   */
  function knownOpenTurn(agent) {
    if (tracker.openTurn(agent.id)) return true
    if (agent.status !== 'running') return false
    let open = null
    try {
      open = openTurnFromLog(agent.session?.snapshotEvents?.())
    } catch {
      open = null
    }
    if (!open) return false
    tracker.seedOpenTurn(agent.id, open)
    return true
  }

  /**
   * DSH reports 'idle' during maintenance while input may already be queued;
   * queued input counts as busy. Injected context (working-directory notices,
   * an injected channel report) waits for the next turn and does not.
   * @param {any} agent
   */
  const inboxEmpty = (agent) => {
    const inbox = agent?.inbox
    if (!inbox) return true
    if (inbox.nextTurn?.length > 0) return false
    return !(inbox.nextStep ?? []).some((/** @type {any} */ m) => !CONTEXT_SOURCE_KINDS.has(m?.source?.kind))
  }
  /** True when the agent can take a plugin message right now (synchronous). @param {any} agent */
  const idleNow = (agent) => agent.status === 'idle' && !tracker.busy(agent.id) && inboxEmpty(agent)

  /**
   * Wait for a registered plugin turn to end, up to the runaway guard's time
   * limit plus a grace period (the guard itself stops the turn at its limit).
   * A message never admitted by then is settled; a turn still running stays a
   * plugin turn (metered, guarded) until its turn/end and is reported with
   * `stillRunning`. `endKind` is how the turn ended (DSH reason kind).
   * @param {import('./turn-tracker.js').PluginTurn} rec
   * @param {{signal?:AbortSignal}} opts
   */
  async function awaitTurn(rec, { signal } = {}) {
    let aborted = false
    const onAbort = () => {
      aborted = true
      cancelSession(rec.sessionId, PLUGIN_STOP_REASONS.aborted)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    const texts = () => ({ text: rec.lastText, texts: [...rec.texts] })
    try {
      await withTimeout(rec.done, cfg().guardMin * 60_000 + END_GRACE_MS)
      if (!rec.ended && rec.turn === null) tracker.abandon(rec, 'not admitted before the wait limit')
      if (!rec.ended) return { ...wakeResult({ meter: rec.meter, reason: null, now: now(), aborted, error: 'turn did not end in time (still tracked)' }), ...texts(), endKind: null, stillRunning: true }
      const agent = svc('agents').get(rec.sessionId)
      if (agent) await withTimeout(Promise.resolve(agent.whenIdle()).catch(() => {}), IDLE_WAIT_MS)
      return { ...wakeResult({ meter: rec.meter, reason: rec.endReason, now: now(), aborted }), ...texts(), endKind: /** @type {any} */ (rec.endReason)?.kind ?? null, stillRunning: false }
    } catch (err) {
      return { ...wakeResult({ meter: rec.meter, reason: null, now: now(), aborted, error: msg(err) }), ...texts(), endKind: null, stillRunning: false }
    } finally {
      signal?.removeEventListener('abort', onAbort)
    }
  }

  /**
   * Send one message to an idle agent and wait for the turn that admits it.
   * The idle check, `beforeSend` and followup run synchronously together, so
   * no user input can slip in between.
   * @param {any} agent
   * @param {string} text
   * @param {{signal?:AbortSignal, meta?:any, beforeSend?:()=>void, onSent?:()=>void, guard?:{budgetDaily:number, guardCalls:number, guardMin:number}}} [opts]
   * @returns {Promise<WakeResult & {text:string, texts?:string[]}>}
   */
  async function runTurn(agent, text, { signal, meta = null, beforeSend, onSent, guard } = {}) {
    const t0 = now()
    if (!idleNow(agent)) return { ...busyResult(now()), text: '' }
    if (signal?.aborted) return { ...wakeResult({ meter: newTurnMeter(t0), reason: null, now: now(), aborted: true, error: 'aborted before start' }), text: '' }
    const message = userMessage(text)
    const rec = tracker.register({ sessionId: agent.id, agent, messageId: message.id, config: guard ?? guardConfig(), meta })
    try {
      beforeSend?.()
      agent.followup(message)
    } catch (err) {
      tracker.withdraw(rec)
      turnEnded(rec)
      return { ...wakeResult({ meter: rec.meter, reason: null, now: now(), error: msg(err) }), text: '' }
    }
    try {
      onSent?.()
    } catch {
      /* caller's notification only */
    }
    return awaitTurn(rec, { signal })
  }

  // ---------------------------------------------------------------------------
  // main conversation: binding

  /** @returns {{sessionId:string|null, state:MainState}} */
  function mainBinding() {
    const st = store.getState()
    const sid = st.mainSessionId ?? null
    const registry = svc('workspaceRegistry')
    let archived = false
    let workspaceExists = true
    try {
      archived = Boolean(sid && registry.archivedSessionIds.includes(sid))
      workspaceExists = !st.mainWorkspaceId || registry.get(st.mainWorkspaceId) !== undefined
    } catch {
      /* registry unavailable: unknown, treated as present */
    }
    const logExists = logCheck.sessionId === sid ? logCheck.exists : null
    return { sessionId: sid, state: mainBindingState({ sessionId: sid, workspaceId: st.mainWorkspaceId ?? null, archived, workspaceExists, logExists }) }
  }

  /** Re-check the log file and tell clients when the binding changed. */
  async function refreshBinding() {
    try {
      const sid = mainId()
      if (sid) {
        const snap = await svc('sessionPersistence').stat(sid).catch(() => null)
        logCheck = { sessionId: sid, exists: snap === undefined ? false : snap === null ? logCheck.exists : true }
      } else logCheck = { sessionId: null, exists: null }
      const state = mainBinding().state
      if (state !== lastBinding) {
        const first = lastBinding === null
        lastBinding = state
        if (!first) {
          logger.info?.(`[task-discovery] main conversation binding: ${state}`)
          await store.transact((tx) => tx.bumpRev()).catch(() => {})
        }
        if (state === 'ok') {
          scheduleStandingRefresh()
          // Valid again (e.g. unarchived): queued channel reports go in, conversations that never existed are created.
          if (!first) {
            void flushPendingRelays()
            void ensureMissingSessions()
          }
        }
      }
      await refreshChannelSessions()
    } catch (err) {
      logger.warn?.(`[task-discovery] checking the main conversation failed: ${msg(err)}`)
    }
  }

  /** Existing main conversation id, or null when it is missing. */
  function openMain() {
    const b = mainBinding()
    return b.state === 'ok' ? b.sessionId : null
  }

  /** Live main agent of a valid binding (resumes it when cold). */
  async function liveMain() {
    const b = mainBinding()
    if (b.state !== 'ok' || !b.sessionId) throw Object.assign(new Error(`main conversation ${b.state}`), { code: 'main-missing' })
    const live = svc('agents').get(b.sessionId)
    if (live) return live
    const r = await svc('sessionController').resolveAgent(b.sessionId)
    if (!r?.agent) throw new Error(`main conversation cannot be resumed: ${msg(r?.error ?? 'unknown')}`)
    return r.agent
  }

  async function canonicalWorkspaceDir() {
    await mkdir(workspaceDir, { recursive: true })
    try {
      return await realpath(workspaceDir)
    } catch {
      return workspaceDir
    }
  }

  /** @type {Promise<{sessionId:string}>|null} */
  let createMainLock = null

  /**
   * Create and bind a new main conversation (the user's button). The channels
   * and their conversations carry on; channels that never had a conversation
   * get one. A configuration request is owed to it (scheduler.kickoff).
   */
  function createMain() {
    if (stopped) return Promise.reject(new Error('Agent runtime is stopped.'))
    createMainLock ??= doCreateMain().finally(() => { createMainLock = null })
    return createMainLock
  }

  async function doCreateMain() {
    const registry = svc('workspaceRegistry')
    const sc = svc('sessionController')
    if (!cfg().mainModel || !cfg().channelModel) throw Object.assign(new Error('Select the main and channel models first.'), { code: 'unconfigured' })
    await refreshBinding()
    if (mainBinding().state === 'ok') throw Object.assign(new Error('The main conversation is still valid; it is not replaced.'), { code: 'main-exists' })
    const dir = await canonicalWorkspaceDir()
    const ws = (await registry.resolveByPath(dir).catch(() => undefined)) ?? (await registry.create(dir, labels(language()).workspace))
    const previous = mainId()
    const created = await sc.create({ workspaceId: ws.id, agentPreset: MAIN_PRESET_ID })
    const sid = created.sessionId
    try {
      await sc.rename({ sessionId: sid, title: labels(language()).mainTitle })
    } catch (err) {
      logger.warn?.(`[task-discovery] naming the main session failed: ${msg(err)}`)
    }
    // Pinned once when created, so it is easy to find; the user may unpin it and it is not pinned again.
    try {
      await registry.pinSession(sid)
    } catch (err) {
      logger.warn?.(`[task-discovery] pinning the main session failed: ${msg(err)}`)
    }
    if (previous && previous !== sid) disarm(previous)
    await store.transact((tx) => {
      tx.state.mainSessionId = sid
      tx.state.mainWorkspaceId = ws.id
      tx.state.mainLastActivityAt = null
      tx.state.mainLastCompactedAt = null
      // Configuration request delivered right after (scheduler.kickoff); persisted so a failed delivery is retried.
      const hasChannels = Array.from(tx.channels()).some((c) => !c.deleted && !c.builtin)
      // afterFreeze: a previous main conversation existed, so the plugin was frozen until now.
      ;/** @type {any} */ (tx.state).kickoffPending = { mainSessionId: sid, mode: hasChannels ? 'existing' : 'init', at: tx.now, ...(previous ? { afterFreeze: true } : {}) }
      tx.log({ actor: 'ui', turnSource: null, target: 'config', targetId: 'main', action: 'create', summary: `main conversation ${sid}` })
    })
    logCheck = { sessionId: sid, exists: true }
    lastUserMessageAt = null
    const agent = svc('agents').get(sid) ?? (await sc.resolveAgent(sid))?.agent
    if (agent) {
      armMain(agent)
      selectModel(agent, cfg().mainModel)
    }
    logger.info?.(`[task-discovery] created main session ${sid}`)
    await refreshBinding()
    // Channels that never had a conversation get one now (no model call).
    await ensureMissingSessions()
    return { sessionId: sid }
  }

  /**
   * Guard the agent's tool calls so the user's other software keeps its state
   * (mail read without marking it read; no sending, filing, flagging or
   * deleting). Applies to the agent and everything it starts.
   * @param {any} agent
   * @returns {(()=>void)|null} disposer
   */
  function installStateGuard(agent) {
    const tools = agent?.ctx?.tools
    if (typeof tools?.guard !== 'function') {
      logger.warn?.(`[task-discovery] tool guards are not available: ${agent?.id} is not protected against changing mail state`)
      return null
    }
    const guard = createStateGuard({
      role: agent.id === mainId() ? 'main' : 'channel',
      cliRules: () => activeRules(/** @type {any} */ (store.getState())),
      peekSupported: (exec) => {
        if (exec?.definition) return declaresMarkRead(exec.definition)
        if (exec?.schema) return declaresMarkRead(exec.schema)
        const def = svc('tools').getAll(exec?.agent ?? agent).find((/** @type {any} */ t) => t?.name === 'email_read')
        return declaresMarkRead(def)
      },
    })
    return tools.guard(guard)
  }

  /** @param {any} session */
  function approvalOf(session) {
    const a = svc('approval')
    return a.overrideOf(session) ?? a.config.policy ?? 'ask'
  }

  /** Attach tools, role section and standing contexts to the main session's agent. @param {any} agent */
  function armMain(agent) {
    try {
      if (!ready || stopped || !agent || agent.id !== mainId() || armed.has(agent.id)) return
      /** @type {(()=>void)[]} */
      const dispose = []
      const offGuard = installStateGuard(agent)
      if (offGuard) dispose.push(offGuard)
      const registry = mainRegistry
      registry.set(agent, [...MAIN_TOOL_NAMES])
      dispose.push(() => registry.set(agent, []))
      const sp = agent.ctx.systemPrompt
      dispose.push(sp.section({ name: 'task-discovery:role', order: 2000, text: MAIN_ROLE_SECTION, interpolate: false }))
      dispose.push(sp.context({ name: 'task-discovery:notes', order: 960, interpolate: false, text: () => renderMainContext({ notes: store.getState().notes, language: language(), maxItems: cfg().maxItems, listCap: cfg().listCap }) }))
      dispose.push(sp.context({ name: 'task-discovery:state', order: 961, interpolate: false, text: () => standingText }))
      dispose.push(sp.context({ name: 'task-discovery:budget', order: 962, interpolate: false, text: () => budgetText() }))
      armed.set(agent.id, { agent, dispose })
      scheduleStandingRefresh()
    } catch (err) {
      logger.warn?.(`[task-discovery] arming the main agent failed: ${msg(err)}`)
    }
  }

  /** @param {string} id */
  function disarm(id) {
    const a = armed.get(id)
    if (!a) return
    armed.delete(id)
    for (const d of a.dispose.reverse()) {
      try {
        d?.()
      } catch {
        /* ignore */
      }
    }
  }

  function budgetText() {
    const st = dailyStatus(store.getState().usage, cfg().budgetDaily, now(), tz)
    return renderBudgetContext({ remaining: st.remaining, limit: st.limit })
  }

  /** Rebuild the standing state text (asynchronous inputs: workspace titles and activity). */
  async function refreshStanding() {
    try {
      const dshWs = deps.listWorkspaces ? await deps.listWorkspaces() : []
      /** @type {Record<string, number|null>} */
      let activity = {}
      try {
        activity = (await conversation()?.workspaceActivity?.()) ?? {}
      } catch {
        activity = {}
      }
      const ctxv = buildMainWakeContext({
        state: store.getState(),
        eventsById: store.eventsMap(),
        channels: store.listChannels(),
        dshWorkspaces: dshWs.map((w) => ({ id: w.id, title: w.title, lastUserMessageAt: activity[w.id] ?? null })),
        now: now(),
        feedback: [],
      })
      const channelExtras = Object.fromEntries(store.listChannels().map((c) => [c.id, { enabledBy: c.enabledBy ?? null, session: channelSessionState(c) }]))
      standingText = renderStandingContext(ctxv, tz, { channelExtras })
    } catch (err) {
      logger.warn?.(`[task-discovery] building the standing context failed: ${msg(err)}`)
    }
  }

  function scheduleStandingRefresh() {
    if (standingTimer || stopped) return
    standingTimer = setTimeout(() => {
      standingTimer = null
      void refreshStanding()
    }, STANDING_DEBOUNCE_MS)
    standingTimer.unref?.()
  }

  /**
   * Wake the main agent with a plugin message (feedback, discovery).
   * @param {any} input MainWakeInput
   * @returns {Promise<WakeResult>}
   */
  async function deliverToMain(input) {
    const t0 = now()
    if (stopped) return wakeResult({ meter: newTurnMeter(t0), reason: null, now: now(), error: 'runtime stopped' })
    const token = reserve('main')
    if (!token) return busyResult(now())
    try {
      if (!cfg().mainModel) return wakeResult({ meter: newTurnMeter(t0), reason: null, now: now(), error: 'no main model configured' })
      const agent = await liveMain()
      if (!idleNow(agent)) return busyResult(now())
      armMain(agent)
      await refreshStanding()
      const text = input.source === 'investigation'
        ? renderInvestigationWakeMessage(input.investigation ?? { quota: 0, done: 0, openLeads: 0 })
        : renderMainWakeMessage({ source: input.source, wakeContext: input.wakeContext, firstDiscovery: Boolean(input.firstDiscovery), kickoff: input.kickoff ?? null, lang: language(), tz })
      const session = agent.session
      const prev = approvalOf(session)
      const needSwitch = prev !== 'never'
      // Persist the switch before making it: a crash mid-turn must not leave the
      // user's session at never. The turn's end puts it back (turnEnded).
      if (needSwitch) await ops.patchStateRuntimeOp(store, { approvalRestore: { sessionId: agent.id, policy: prev } })
      const res = await runTurn(agent, text, {
        signal: input.signal,
        meta: {
          source: input.source,
          onEnd: () => {
            if (input.kickoff) kickoffTurnRunning = false
            ops.patchStateRuntimeOp(store, { mainLastActivityAt: now() }).catch(() => {})
          },
        },
        beforeSend: () => {
          if (needSwitch) dsh.setApprovalPolicy(session, 'never')
        },
        onSent: () => {
          // The configuration turn is running: channel reports reach it directly from now on.
          if (input.kickoff) kickoffTurnRunning = true
          input.onSent?.()
        },
        // A turn the user's click started (configuration request) is not cut by the daily cap; the runaway guard stays.
        guard: input.ignoreDailyCap ? { ...guardConfig(), budgetDaily: Number.MAX_SAFE_INTEGER } : undefined,
      })
      if (input.kickoff && !res.ok) kickoffTurnRunning = false
      // Not sent: nothing was switched.
      if (res.stopped === 'busy' && needSwitch) await ops.patchStateRuntimeOp(store, { approvalRestore: null })
      const { text: _t, ...out } = res
      if (out.ok) {
        const told = /** @type {any} */ (input.wakeContext)?.dropped
        if (told && told.feedback) {
          store.transact((tx) => {
            const st = /** @type {any} */ (tx.state)
            st.feedbackDropped = Math.max(0, Number(st.feedbackDropped ?? 0) - Number(told.feedback ?? 0))
          }, { silent: true }).catch(() => {})
        }
      }
      return out
    } catch (err) {
      logger.warn?.(`[task-discovery] main wake failed: ${msg(err)}`)
      return wakeResult({ meter: newTurnMeter(t0), reason: null, now: now(), error: msg(err) })
    } finally {
      release('main', token)
    }
  }

  /**
   * Put back an approval policy the plugin switched to never and has not
   * restored yet (also after a crash: the switch is persisted first). DSH has
   * no "clear override" write; when the session had no override the value
   * written back is the effective default (same behaviour).
   * Called when a plugin turn ends (turnEnded) and when an agent comes up.
   * @param {any} agent live agent of the session named in the record
   */
  async function restorePendingApproval(agent) {
    try {
      const pending = /** @type {any} */ (store.getState()).approvalRestore
      if (!pending || !agent || pending.sessionId !== agent.id) return
      if (tracker.record(agent.id)) return
      if (approvalOf(agent.session) === 'never' && pending.policy !== 'never') dsh.setApprovalPolicy(agent.session, pending.policy)
      await ops.patchStateRuntimeOp(store, { approvalRestore: null })
    } catch (err) {
      logger.warn?.(`[task-discovery] restoring the approval policy failed: ${msg(err)}`)
    }
  }

  async function initLastUserMessage() {
    try {
      const sid = mainId()
      if (!sid) return
      const live = svc('agents').get(sid)
      /** @type {readonly any[]} */
      let events = []
      if (live) events = live.session.snapshotEvents()
      else events = (await svc('sessionQuery')?.readSession(sid))?.events ?? []
      const t = lastUserMessageTime(events)
      if (t !== null && (lastUserMessageAt === null || t > lastUserMessageAt)) lastUserMessageAt = t
    } catch (err) {
      logger.debug?.(`[task-discovery] reading main session activity failed: ${msg(err)}`)
    }
  }

  // ---------------------------------------------------------------------------
  // channel conversations
  //
  // A channel is one ordinary conversation in the plugin workspace, recognised
  // by its session id (stored in the channel record) and assembled in
  // `agent/created`, which fires each time the session's agent is created or
  // resumed — whoever does it (this runtime, the GUI, a cold resume) — before
  // its first step.

  /** @param {string} channelId */
  const channelModel = (channelId) => store.getChannel(channelId)?.model ?? cfg().channelModel

  /** Title a channel conversation is created with. @param {string} name */
  const channelTitle = (name) => `${labels(language()).channelPrefix} · ${name}`

  /** @param {ChannelArm} arm */
  function runArmDisposers(arm) {
    for (const d of [arm.restrict, ...arm.roots.splice(0), ...arm.dispose.splice(0).reverse()]) {
      try {
        d?.()
      } catch {
        /* agent may already be gone */
      }
    }
    arm.restrict = null
  }

  /**
   * Attach the conversation readers (built-in channel), the role section and
   * the instructions context to a channel conversation's agent, then apply its
   * restriction, sandbox, approval and any pending model switch. Idempotent
   * per agent instance.
   * @param {any} agent
   * @returns {ChannelArm|undefined}
   */
  function armChannel(agent) {
    try {
      if (!ready || stopped || !agent) return undefined
      const ch = channelOfSession(agent.id)
      if (!ch) return undefined
      const prev = channelArms.get(agent.id)
      if (prev && prev.agent === agent) return prev
      if (prev) {
        runArmDisposers(prev)
        channelArms.delete(agent.id)
      }
      const channelId = ch.id
      /** @type {ChannelArm} */
      const arm = { channelId, sessionId: agent.id, agent, dispose: [], restrict: null, roots: [], ownTools: [] }
      const own = [
        nothingNewTool({ mark: () => relay.markNothingNew(agent.id) }),
        leadAddTool({
          add: (input) => ops.addLeadOp(store, { input: { ...input, from: { kind: 'channel', channelId } }, actor: 'system' }),
          whenFull: 'Do not add it now; if it matters more than the open leads, say so in your report.',
        }),
      ]
      if (ch.builtin === 'conversation') own.push(...sessionReadTools({ conversation, now }))
      for (const spec of own) {
        arm.dispose.push(agent.ctx.tools.register(toDshTool(spec)))
        arm.ownTools.push(spec.name)
      }
      const offGuard = installStateGuard(agent)
      if (offGuard) arm.dispose.push(offGuard)
      const sp = agent.ctx.systemPrompt
      arm.dispose.push(sp.section({ name: 'task-discovery:channel-role', order: 2000, text: CHANNEL_ROLE_SECTION, interpolate: false }))
      arm.dispose.push(sp.context({
        name: 'task-discovery:channel-instructions',
        order: 960,
        interpolate: false,
        text: () => {
          const c = store.getChannel(channelId)
          return c ? renderChannelInstructions(c) : ''
        },
      }))
      channelArms.set(agent.id, arm)
      refreshChannel(arm)
      void registerRoots(arm)
      const want = pendingModel.get(channelId)
      if (want) {
        pendingModel.delete(channelId)
        selectModel(agent, want)
      }
      return arm
    } catch (err) {
      logger.warn?.(`[task-discovery] arming channel conversation ${agent?.id} failed: ${msg(err)}`)
      return undefined
    }
  }

  /**
   * Re-apply settings that may change between wakes: tool whitelist, sandbox
   * mode and approval. (The model is not re-selected here: it is synced when
   * the settings change, and the user may switch it in the conversation.)
   * @param {ChannelArm} arm
   */
  function refreshChannel(arm) {
    const agent = arm.agent
    const ch = store.getChannel(arm.channelId)
    if (!ch) throw new Error('channel vanished')
    const session = agent.session
    // Sandbox: workspace-write rooted at the conversation's working directory
    // (the channel's state directory), approval never.
    if (svc('sandboxPolicy').overrideOf(session) !== 'workspace-write') dsh.setSandboxMode(session, 'workspace-write')
    if (approvalOf(session) !== 'never') dsh.setApprovalPolicy(session, 'never')
    if (arm.restrict) {
      try {
        arm.restrict()
      } catch {
        /* ignore */
      }
      arm.restrict = null
    }
    const available = svc('tools').getAll(agent).map((/** @type {any} */ t) => t.name)
    const filter = channelToolFilter({ whitelist: ch.tools, shell: ch.shell, available, ownTools: arm.ownTools })
    /** @type {any} */
    const restriction = {}
    if (filter.allow) restriction.allow = filter.allow
    if (filter.deny) restriction.deny = filter.deny
    if (restriction.allow || restriction.deny) {
      try {
        arm.restrict = agent.ctx.tools.restrict(restriction)
      } catch (err) {
        logger.warn?.(`[task-discovery] tool restriction for ${arm.channelId} failed (${msg(err)}); allowing only its own tools`)
        arm.restrict = agent.ctx.tools.restrict({ allow: [] })
      }
    }
    if (filter.dropped.length) logger.info?.(`[task-discovery] channel ${arm.channelId}: unknown whitelisted tools ignored: ${filter.dropped.join(', ')}`)
  }

  /** Register existing extra writable directories for this live session. @param {ChannelArm} arm */
  async function registerRoots(arm) {
    const policy = svc('sandboxPolicy')
    const ch = store.getChannel(arm.channelId)
    for (const d of arm.roots.splice(0)) {
      try {
        d()
      } catch {
        /* ignore */
      }
    }
    if (!ch) return
    for (const p of ch.writablePaths) {
      try {
        const st = await stat(p)
        if (!st.isDirectory() || channelArms.get(arm.sessionId) !== arm) continue
        arm.roots.push(policy.registerWritableRoot(arm.agent.session, p))
      } catch {
        /* missing directory: execution would reject it, so it is skipped */
      }
    }
  }

  /**
   * State of a channel's conversation: none (never created), archived,
   * missing (its log is gone; checked asynchronously) or ok.
   * @param {import('./core/types.js').TdChannel|undefined} ch
   * @returns {'ok'|'archived'|'missing'|'none'}
   */
  function channelSessionState(ch) {
    const sid = ch?.sessionId
    if (!sid) return 'none'
    try {
      if (svc('workspaceRegistry').archivedSessionIds.includes(sid)) return 'archived'
    } catch {
      /* unknown: fall through */
    }
    return sessionExists.get(sid) === false ? 'missing' : 'ok'
  }

  /** Re-check that channel conversations still have a log. */
  async function refreshChannelSessions() {
    const p = svc('sessionPersistence')
    for (const ch of store.listChannels()) {
      if (!ch.sessionId || ch.deleted) continue
      const snap = await p.stat(ch.sessionId).catch(() => null)
      if (snap === undefined) sessionExists.set(ch.sessionId, false)
      else if (snap) sessionExists.set(ch.sessionId, true)
    }
  }

  /**
   * Whether a recorded conversation can still be used: 'gone' only on
   * evidence (archived, or its log does not exist); a check that fails is
   * 'unknown' and never leads to a replacement.
   * @param {string} sid
   * @returns {Promise<'usable'|'gone'|'unknown'>}
   */
  async function sessionUsable(sid) {
    try {
      if (svc('workspaceRegistry').archivedSessionIds.includes(sid)) return 'gone'
    } catch {
      return 'unknown'
    }
    let snap
    try {
      snap = await svc('sessionPersistence').stat(sid)
    } catch {
      return 'unknown'
    }
    if (snap === undefined) {
      sessionExists.set(sid, false)
      return 'gone'
    }
    if (snap) sessionExists.set(sid, true)
    return 'usable'
  }

  /**
   * The channel's live conversation agent: the recorded conversation when it
   * is usable, otherwise a new conversation in the plugin workspace (titled
   * "渠道 · <name>", working directory = the channel's state directory, the
   * channel model). Serialized per channel.
   * @param {string} channelId
   * @returns {Promise<{sessionId:string, agent:any, created:boolean}>}
   */
  function ensureChannelSession(channelId) {
    const pending = sessionLocks.get(channelId)
    if (pending) return pending
    const p = doEnsureChannelSession(channelId).finally(() => sessionLocks.delete(channelId))
    sessionLocks.set(channelId, p)
    return p
  }

  /** @param {string} channelId */
  async function doEnsureChannelSession(channelId) {
    const ch = store.getChannel(channelId)
    if (!ch || ch.deleted) throw Object.assign(new Error(`channel ${channelId} not found`), { code: 'gone' })
    const sc = svc('sessionController')
    if (ch.sessionId) {
      const usable = await sessionUsable(ch.sessionId)
      if (usable === 'unknown') throw Object.assign(new Error(`the state of the conversation ${ch.sessionId} cannot be checked now; retried later`), { code: 'retry' })
      if (usable === 'usable') {
        // An existing conversation that does not come up is retried later, never replaced (it would be orphaned).
        let live = svc('agents').get(ch.sessionId)
        if (!live) {
          const r = await Promise.resolve(sc.resolveAgent(ch.sessionId)).catch((err) => ({ error: err }))
          live = r?.agent
          if (!live) throw Object.assign(new Error(`the conversation ${ch.sessionId} cannot be resumed now (${msg(r?.error ?? 'unknown')}); retried later`), { code: 'retry' })
        }
        armChannel(live)
        return { sessionId: ch.sessionId, agent: live, created: false }
      }
    }
    if (!cfg().enabled) throw Object.assign(new Error('the plugin is switched off'), { code: 'disabled' })
    const model = channelModel(channelId)
    if (!model) throw Object.assign(new Error('no channel model configured'), { code: 'unconfigured' })
    const registry = svc('workspaceRegistry')
    const dir = await canonicalWorkspaceDir()
    const ws = await Promise.resolve(registry.resolveByPath(dir)).catch(() => undefined)
    if (!ws) throw Object.assign(new Error('the plugin workspace does not exist (create the main conversation first)'), { code: 'workspace-missing' })
    await ensureChannelDirs(channelId)
    const created = await sc.create({ workspaceId: ws.id, agentPreset: CHANNEL_PRESET_ID })
    const sid = created.sessionId
    const title = channelTitle(ch.name)
    // Record first: agent/created recognises the conversation by this id.
    /** @type {boolean} */
    let recorded
    try {
      recorded = await store.transact((tx) => {
        const c = tx.getChannel(channelId)
        if (!c || c.deleted) return false
        tx.putChannel({ ...c, sessionId: sid, sessionTitle: title })
        return true
      }, { silent: true })
    } catch (err) {
      // Not recorded: archive it rather than leave an unowned conversation.
      await Promise.resolve(registry.archiveSession(sid, { stopActivity: true })).catch(() => {})
      throw err
    }
    if (!recorded) {
      await Promise.resolve(registry.archiveSession(sid, { stopActivity: true })).catch(() => {})
      throw Object.assign(new Error(`channel ${channelId} was deleted meanwhile`), { code: 'gone' })
    }
    sessionExists.set(sid, true)
    const agent = svc('agents').get(sid) ?? (await sc.resolveAgent(sid))?.agent
    if (!agent) throw new Error(`the new conversation ${sid} cannot be opened`)
    try {
      await sc.rename({ sessionId: sid, title })
    } catch (err) {
      logger.warn?.(`[task-discovery] naming the conversation of ${channelId} failed: ${msg(err)}`)
    }
    try {
      // The sandbox root follows the working directory: only the channel's own state directory is writable.
      await svc('workingDirectory').set(agent, channelDirs(channelId).state, AbortSignal.timeout(30_000))
    } catch (err) {
      logger.warn?.(`[task-discovery] setting the working directory of ${channelId} failed: ${msg(err)}`)
    }
    armChannel(agent)
    selectModel(agent, model)
    logger.info?.(`[task-discovery] created conversation ${sid} for channel ${channelId}`)
    scheduleStandingRefresh()
    return { sessionId: sid, agent, created: true }
  }

  /**
   * Create the conversations of enabled channels that never had one (a
   * channel's conversation is created with the channel; channels from before
   * revision 4 get theirs when the main conversation is valid). Archived or missing
   * conversations are replaced only when the channel next runs.
   */
  async function ensureMissingSessions() {
    if (mainBinding().state !== 'ok' || !cfg().enabled || !cfg().channelModel) return
    for (const ch of store.listChannels()) {
      // A disabled channel gets its conversation when it is switched on and next runs.
      if (ch.deleted || !ch.enabled || ch.sessionId || stopped) continue
      try {
        await ensureChannelSession(ch.id)
      } catch (err) {
        logger.warn?.(`[task-discovery] creating the conversation of ${ch.id} failed: ${msg(err)}`)
      }
    }
  }

  /**
   * One plugin turn in a channel conversation (a scheduled wake or a question
   * from the main agent): reserved synchronously, so one channel never runs
   * two plugin turns at once.
   * @param {string} channelId
   * @param {string} text
   * @param {{signal?:AbortSignal, source:'channel'|'ask', meta?:any}} opts
   */
  async function channelTurn(channelId, text, { signal, source, meta: extra = {} }) {
    const t0 = now()
    const fail = (/** @type {string} */ e, /** @type {string} */ code = 'error') => ({ ...wakeResult({ meter: newTurnMeter(t0), reason: null, now: now(), error: e }), text: '', texts: /** @type {string[]} */ ([]), code })
    const busy = () => ({ ...busyResult(now()), text: '', texts: /** @type {string[]} */ ([]), code: 'busy' })
    if (stopped) return fail('runtime stopped')
    const ch = store.getChannel(channelId)
    if (!ch || ch.deleted) return fail(`channel ${channelId} not found`, 'gone')
    if (!ch.enabled) return fail(`channel ${channelId} is disabled`, 'disabled')
    const key = keyOf(channelId)
    const token = reserve(key)
    if (!token) return busy()
    try {
      const recorded = ch.sessionId ? svc('agents').get(ch.sessionId) : undefined
      if (recorded && !idleNow(recorded)) return busy()
      const { agent } = await ensureChannelSession(channelId)
      if (!idleNow(agent)) return busy()
      const arm = armChannel(agent)
      if (arm) {
        refreshChannel(arm)
        await registerRoots(arm)
      }
      const meta = Object.assign(extra, {
        source,
        channelId,
        onEnd: () => {
          ops.patchChannelRuntimeOp(store, { id: channelId, patch: { lastActivityAt: now() } }).catch(() => {})
        },
      })
      const res = await runTurn(agent, text, { signal, meta })
      // Switched off during the turn (its next step was blocked): not a failure of the channel.
      if (!res.ok && res.endKind === 'blocked' && !store.getChannel(channelId)?.enabled) {
        return { ...res, ok: true, stopped: null, error: undefined, code: 'ok' }
      }
      return { ...res, code: res.ok ? 'ok' : res.stopped ?? 'error' }
    } catch (err) {
      logger.warn?.(`[task-discovery] channel ${channelId} turn failed: ${msg(err)}`)
      return fail(msg(err), codeOf(err) || 'error')
    } finally {
      release(key, token)
    }
  }

  /**
   * Scheduled wake of a channel (new items, self-check). Needs a valid main
   * conversation: while it is missing the plugin is frozen.
   * @param {string} channelId
   * @param {any} input ChannelWakeInput
   * @returns {Promise<WakeResult>}
   */
  async function wakeChannel(channelId, input) {
    const t0 = now()
    if (mainBinding().state !== 'ok') return wakeResult({ meter: newTurnMeter(t0), reason: null, now: now(), error: 'main conversation missing' })
    const text = renderChannelWakeMessage({
      reason: input?.reason ?? 'pending',
      pending: Array.isArray(input?.pending) ? input.pending : [],
      anchors: Array.isArray(input?.anchors) ? input.anchors : [],
      remainingBudget: Number(input?.remainingBudget ?? 0),
      now: now(),
      tz,
    })
    const { text: _t, texts: _x, code: _c, endKind: _k, stillRunning: _r, ...out } = await channelTurn(channelId, text, { signal: input?.signal, source: 'channel' })
    return out
  }

  /**
   * A question from the main agent (td_channel_ask): one turn in the channel
   * conversation; its texts are the answer (not relayed again).
   * @param {string} channelId
   * @param {string} question
   * @param {AbortSignal} [signal]
   */
  async function askChannel(channelId, question, signal) {
    if (!question.trim()) return { ok: false, answer: '', error: 'empty question', calls: 0, code: 'invalid-input' }
    const remaining = Math.max(0, cfg().budgetDaily - todayCalls())
    const meta = { source: 'ask' }
    const res = await channelTurn(channelId, renderChannelAskMessage({ question, remainingBudget: remaining }), { signal, source: 'ask', meta })
    // Still running after the wait: from now on it is an ordinary channel turn, relayed when it ends.
    if (res.stillRunning) meta.source = 'channel'
    const answer = (res.texts?.length ? res.texts.join('\n\n') : res.text) || ''
    return { ok: res.ok, answer, error: res.error, calls: res.calls, code: res.code, stopped: res.stopped }
  }

  /**
   * Restrict every descendant of a channel conversation (subagents it starts
   * do not inherit its scoped restriction). Walks live and persisted headers.
   * @param {any} agent
   */
  async function armDescendant(agent) {
    try {
      if (stopped || !agent?.session.header.parentSession) return
      if (channelOfSession(agent.id)) return
      const ch = await channelAncestorOf(agent.session.header.parentSession)
      if (!ch || stopped) return
      const available = svc('tools').getAll(agent).map((/** @type {any} */ t) => t.name)
      const filter = channelToolFilter({ whitelist: ch.tools, shell: ch.shell, available })
      /** @type {any} */
      const restriction = {}
      if (filter.allow) restriction.allow = filter.allow
      if (filter.deny) restriction.deny = filter.deny
      if (restriction.allow || restriction.deny) agent.ctx.tools.restrict(restriction)
    } catch (err) {
      logger.warn?.(`[task-discovery] restricting a child of a channel conversation failed: ${msg(err)}`)
      try {
        agent.cancel({ kind: 'hook', reason: 'task-discovery: child restriction failed' })
      } catch {
        /* ignore */
      }
    }
  }

  /**
   * Channel whose conversation is an ancestor of `sid` (inclusive), walking
   * live and persisted headers.
   * @param {string} sid
   */
  async function channelAncestorOf(sid) {
    let id = sid
    let refreshed = false
    for (let depth = 0; id && depth < MAX_DEPTH; depth++) {
      const ch = channelOfSession(id)
      if (ch) return ch
      let h = headers.get(id)
      if (!h && !refreshed) {
        refreshed = true
        await headers.ensure()
        h = headers.get(id)
      }
      id = h?.parentSession ?? null
    }
    return undefined
  }

  /**
   * Detach what the plugin attached to a channel conversation (deleted, or
   * the plugin stopping). The conversation itself is owned by DSH.
   * @param {string} channelId
   */
  function releaseChannel(channelId) {
    for (const [key, arm] of [...channelArms]) {
      if (arm.channelId !== channelId) continue
      channelArms.delete(key)
      runArmDisposers(arm)
    }
  }

  /** The disabled channel whose conversation this step belongs to (the step is stopped before any model call). @param {any} payload */
  function blockedChannelOf(payload) {
    const ch = channelOfSession(payload?.agent?.id)
    return ch && !ch.enabled ? ch : undefined
  }

  /**
   * Delete a channel (admin page and td_channel_delete alike): stop and
   * archive its conversation, keep a tombstone (with `mergeInto`, its active
   * events move to that channel first), remove its scripts and files. Not
   * undoable; the built-in channel cannot be deleted.
   * @param {string} channelId
   * @param {{mergeInto?:string|null, actor?:'ui'|'main-agent'|'system', turnSource?:any}} [opts]
   */
  async function deleteChannel(channelId, { mergeInto = null, actor = 'system', turnSource = null } = {}) {
    const ch = store.getChannel(channelId)
    if (!ch || ch.deleted) return { ok: false, code: 'not-found', message: `channel ${channelId} not found` }
    if (ch.builtin) return { ok: false, code: 'builtin-channel', message: 'the built-in channel cannot be deleted; switch it off instead' }
    if (mergeInto) {
      const target = store.getChannel(mergeInto)
      if (!target || target.deleted || mergeInto === channelId) return { ok: false, code: 'invalid-input', message: `mergeInto ${mergeInto} is not another existing channel` }
    }
    return channelLock(channelId, async () => {
      if (ch.sessionId) {
        // The conversation must be archived first: otherwise it would stay usable, unrestricted and unmetered.
        const registry = svc('workspaceRegistry')
        try {
          if (!registry.archivedSessionIds.includes(ch.sessionId)) {
            if (tracker.record(ch.sessionId)) cancelSession(ch.sessionId, PLUGIN_STOP_REASONS.deleted)
            await registry.archiveSession(ch.sessionId, { stopActivity: true })
          }
        } catch (err) {
          logger.warn?.(`[task-discovery] archiving the conversation of ${channelId} failed: ${msg(err)}`)
          return { ok: false, code: 'archive-failed', message: `the channel's conversation could not be archived (${msg(err)}); nothing was deleted` }
        }
      }
      const res = await ops.deleteChannelOp(store, { id: channelId, mergeInto, actor, turnSource })
      if (!res.ok) return res
      releaseChannel(channelId)
      let filesRemoved = false
      try {
        await removeChannelDir(channelId)
        filesRemoved = true
      } catch (err) {
        logger.warn?.(`[task-discovery] removing the files of ${channelId} failed: ${msg(err)}`)
      }
      scheduleStandingRefresh()
      return { ok: true, archived: Boolean(ch.sessionId), filesRemoved, moved: res.moved }
    })
  }

  /**
   * Move scripts between channels with their progress: files the moved
   * scripts name inside the source channel's directory are copied to the
   * same place under the target (the source copies stay until that channel
   * is deleted).
   * @param {{from:string, to:string, scriptIds:string[], actor?:any, turnSource?:any}} args
   */
  function moveScripts(/** @type {{from:string, to:string, scriptIds:string[], actor?:any, turnSource?:any}} */ args) {
    // Both channels locked, in a fixed order (no deadlock with another move the other way).
    const [a, b] = [String(args.from), String(args.to)].sort()
    return channelLock(a, () => (a === b ? doMoveScripts(args) : channelLock(b, () => doMoveScripts(args))))
  }

  /** @param {{from:string, to:string, scriptIds:string[], actor?:any, turnSource?:any}} args */
  async function doMoveScripts({ from, to, scriptIds, actor = 'system', turnSource = null }) {
    const src = store.getChannel(from)
    if (!src || src.deleted) return { ok: false, code: 'not-found', message: `channel ${from} not found` }
    const ids = new Set(scriptIds)
    const fromDir = join(workspaceDir, 'channels', from)
    const toDir = join(workspaceDir, 'channels', to)
    /** Files inside the source directory that the moved scripts name. @type {Map<string, string>} abs -> relative */
    const files = new Map()
    for (const sc of src.scripts) {
      if (!ids.has(sc.id)) continue
      for (const a of sc.argv) {
        if (!a || a.startsWith('-')) continue
        const abs = isAbsolute(a) ? a : resolvePath(fromDir, a)
        if (!abs.startsWith(fromDir + sep)) continue
        try {
          if ((await stat(abs)).isFile()) files.set(abs, relative(fromDir, abs))
        } catch {
          /* not a file */
        }
      }
    }
    const rewriteArgv = (/** @type {string[]} */ argv) => argv.map((a) => {
      if (!isAbsolute(a)) return a
      const rel = files.get(a)
      return rel ? join(toDir, rel) : a
    })
    const res = await ops.moveScriptsOp(store, { from, to, scriptIds, rewriteArgv, actor, turnSource })
    if (!res.ok) return res
    /** @type {string[]} */
    const copied = []
    /** @type {string[]} */
    const failed = []
    for (const [abs, rel] of files) {
      try {
        const dest = join(toDir, rel)
        await mkdir(dirname(dest), { recursive: true })
        await copyFile(abs, dest)
        copied.push(rel)
      } catch {
        failed.push(rel)
      }
    }
    return { ok: true, scripts: res.scripts.map((/** @type {any} */ sc) => sc.id), copied, failed }
  }

  /**
   * Switch a channel conversation's model now when it is loaded (only this
   * session; the user's default model is not touched); otherwise the switch
   * is applied when the conversation next comes up.
   * @param {string} channelId
   */
  function syncChannelModel(channelId) {
    const ch = store.getChannel(channelId)
    const sel = channelModel(channelId)
    if (!ch || ch.deleted || !sel || !ch.sessionId) return
    const live = svc('agents').get(ch.sessionId)
    if (live) selectModel(live, sel)
    else pendingModel.set(channelId, sel)
  }

  /** Switch the main conversation to the configured main model. */
  async function syncMainModel() {
    const sel = cfg().mainModel
    if (!sel || mainBinding().state !== 'ok') return
    try {
      selectModel(await liveMain(), sel)
    } catch (err) {
      logger.warn?.(`[task-discovery] switching the main model failed: ${msg(err)}`)
    }
  }

  // ---------------------------------------------------------------------------
  // lead investigations (CONTRACT §23)

  /** The investigation running now; one at a time. @type {{leadId:string, sessionId:string|null}|null} */
  let investigation = null

  /**
   * Investigate one lead (td_investigate): a new conversation in the plugin
   * workspace on the main model, working directory a fresh directory under
   * investigations/ (the only writable place), approval never, the
   * conversation-wide state guard, no td_ / schedule_ tools but its own
   * report tool. Its turn is a plugin turn (metered, wider runaway guard,
   * INVESTIGATION_MAX_MIN). The lead goes open -> checking -> found / nothing,
   * or back to open when no report came; the conversation is archived.
   * @param {{leadId:string, focus?:string|null, signal?:AbortSignal}} args
   * @returns {Promise<{ok:true, view:Record<string, unknown>} | {ok:false, code:string, message:string}>}
   */
  async function investigate({ leadId, focus = null, signal }) {
    if (stopped || !ready) return { ok: false, code: 'stopped', message: 'the agent runtime is not running' }
    if (investigation) return { ok: false, code: 'busy', message: `another investigation is running (lead ${investigation.leadId}); one runs at a time` }
    const lead = store.getLead(leadId)
    if (!lead) return { ok: false, code: 'not-found', message: `lead ${leadId} not found` }
    if (lead.status !== 'open' && lead.status !== 'nothing') return { ok: false, code: 'invalid-transition', message: `lead ${leadId} is ${lead.status}; only an open lead (or one closed as nothing, to check again) can be investigated` }
    const model = cfg().mainModel
    if (!model) return { ok: false, code: 'unconfigured', message: 'no main model configured' }
    // Taken before the first await: a second call meanwhile is refused.
    const run = { leadId, sessionId: /** @type {string|null} */ (null) }
    investigation = run
    try {
      return await doInvestigate(run, lead, focus, model, signal)
    } finally {
      investigation = null
    }
  }

  /**
   * @param {{leadId:string, sessionId:string|null}} run
   * @param {import('./core/types.js').TdLead} lead
   * @param {string|null} focus
   * @param {{provider:string, model:string}} model
   * @param {AbortSignal|undefined} signal
   */
  async function doInvestigate(run, lead, focus, model, signal) {
    const who = { actor: /** @type {const} */ ('main-agent'), turnSource: currentTurnSource() }
    if (lead.status === 'nothing') {
      const r = await ops.transitionLeadOp(store, { id: lead.id, to: 'open', ...who })
      if (!r.ok) return { ok: false, code: r.code, message: `lead ${lead.id} could not be reopened` }
    }
    const started = await ops.transitionLeadOp(store, { id: lead.id, to: 'checking', ...who })
    if (!started.ok) return { ok: false, code: started.code, message: `lead ${lead.id} could not be started (${started.code})` }
    const registry = svc('workspaceRegistry')
    const sc = svc('sessionController')
    /** @type {import('./investigate.js').InvestigationReport|null} */
    let report = null
    /** @type {(()=>void)[]} */
    const dispose = []
    /** @type {any} */
    let res = null
    /** @type {string|null} */
    let failure = null
    try {
      const ws = await Promise.resolve(registry.resolveByPath(await canonicalWorkspaceDir())).catch(() => undefined)
      if (!ws) throw new Error('the plugin workspace does not exist')
      const workDir = join(workspaceDir, 'investigations', `${lead.id}-${now()}`)
      await mkdir(workDir, { recursive: true })
      const created = await sc.create({ workspaceId: ws.id, agentPreset: MAIN_PRESET_ID })
      run.sessionId = created.sessionId
      // Kept until it is archived: a conversation left by a crash is archived at the next start.
      await store.transact((tx) => { /** @type {any} */ (tx.state).investigationSessionId = created.sessionId }, { silent: true }).catch(() => {})
      const agent = svc('agents').get(created.sessionId) ?? (await sc.resolveAgent(created.sessionId))?.agent
      if (!agent) throw new Error(`the investigation conversation ${created.sessionId} cannot be opened`)
      try {
        await sc.rename({ sessionId: agent.id, title: investigationTitle(lead) })
      } catch (err) {
        logger.warn?.(`[task-discovery] naming the investigation conversation failed: ${msg(err)}`)
      }
      try {
        // The sandbox root follows the working directory: only this run's directory is writable.
        await svc('workingDirectory').set(agent, workDir, AbortSignal.timeout(30_000))
      } catch (err) {
        logger.warn?.(`[task-discovery] setting the working directory of the investigation failed: ${msg(err)}`)
      }
      dsh.setSandboxMode(agent.session, 'workspace-write')
      dsh.setApprovalPolicy(agent.session, 'never')
      const offGuard = installStateGuard(agent)
      if (offGuard) dispose.push(offGuard)
      dispose.push(agent.ctx.tools.register(toDshTool(investigationReportTool({ onReport: (r) => { report = r } }))))
      dispose.push(agent.ctx.systemPrompt.section({ name: 'task-discovery:investigator-role', order: 2000, text: INVESTIGATOR_ROLE_SECTION, interpolate: false }))
      // The plugin's own tools (td_*, schedule_*) are the main conversation's: only the report tool is left.
      const deny = svc('tools').getAll(agent).map((/** @type {any} */ t) => String(t.name)).filter((n) => MAIN_ONLY_TOOL_RE.test(n) && n !== REPORT_TOOL_NAME)
      if (deny.length) dispose.push(agent.ctx.tools.restrict({ deny }))
      selectModel(agent, model)
      const text = renderInvestigationMessage({ lead: started.lead, focus, workDir, today: localDateKey(now(), tz), languageName: languageName(language()) })
      res = await runTurn(agent, text, { signal, meta: { source: 'investigation', leadId: lead.id }, guard: investigationGuard(cfg()) })
    } catch (err) {
      failure = msg(err)
      logger.warn?.(`[task-discovery] investigation of ${lead.id} failed: ${failure}`)
    } finally {
      // DSH has no delete: the one-off conversation is archived (stopping anything still running).
      if (run.sessionId) {
        await Promise.resolve(registry.archiveSession(run.sessionId, { stopActivity: true })).catch((err) => logger.warn?.(`[task-discovery] archiving the investigation conversation failed: ${msg(err)}`))
        await store.transact((tx) => { /** @type {any} */ (tx.state).investigationSessionId = null }, { silent: true }).catch(() => {})
      }
      for (const d of dispose.reverse()) {
        try {
          d()
        } catch {
          /* agent may be gone */
        }
      }
    }
    const turnNote = res && !res.ok ? `the investigation turn ended early: ${res.error ?? res.stopped}` : null
    const done = /** @type {import('./investigate.js').InvestigationReport|null} */ (report)
    if (!done) {
      await ops.transitionLeadOp(store, { id: lead.id, to: 'open', ...who }).catch(() => {})
      return { ok: false, code: 'no-report', message: `The investigation ended without a report (${failure ?? turnNote ?? 'the investigator did not call the report tool'}); the lead is open again.` }
    }
    const to = leadStatusOf(done.outcome)
    const fin = await ops.transitionLeadOp(store, { id: lead.id, to, result: leadResultText(done), ...who })
    if (!fin.ok) {
      logger.warn?.(`[task-discovery] recording the result of ${lead.id} failed: ${fin.code}`)
      await ops.transitionLeadOp(store, { id: lead.id, to: 'open', ...who }).catch(() => {})
    }
    const next = done.outcome === 'found'
      ? `Check the draft against the lists; if it is worth showing, create it with td_event_create and leadId ${lead.id}.`
      : done.outcome === 'keep' ? 'Stored; nothing to show the user.' : 'Nothing to do; the lead is closed as nothing.'
    return {
      ok: true,
      view: {
        lead: lead.id,
        outcome: done.outcome,
        leadStatus: fin.ok ? to : 'open (the result could not be recorded)',
        summary: done.summary,
        ...(done.draft ? { draft: done.draft } : {}),
        calls: Number(res?.calls ?? 0),
        minutes: Math.round(Number(res?.durationMs ?? 0) / 6000) / 10,
        ...(turnNote ? { note: turnNote } : {}),
        conversation: run.sessionId,
        next,
      },
    }
  }

  // ---------------------------------------------------------------------------
  // relaying channel turns to the main conversation

  /** The configuration turn's message is in the main conversation and the turn has not ended. */
  let kickoffTurnRunning = false

  /** Turns started by td_channel_ask, by `<session>#<turn>` -> the turn's meta (kept past the tracker record). @type {Map<string, any>} */
  const askTurns = new Map()

  /** @param {string} sid @param {number} turn */
  function relayTurnInfo(sid, turn) {
    const key = `${sid}#${turn}`
    const ask = askTurns.get(key)
    askTurns.delete(key)
    // The ask's meta object is shared: a question that outlived its wait became an ordinary turn.
    if (ask && ask.source === 'ask') return { skip: true, origin: /** @type {const} */ ('plugin') }
    const rec = tracker.record(sid)
    if (rec && rec.turn === turn) {
      if (rec.meta?.source === 'ask') return { skip: true, origin: /** @type {const} */ ('plugin') }
      return { skip: false, origin: rec.meta?.unattended ? /** @type {const} */ ('other') : /** @type {const} */ ('plugin') }
    }
    if (ask) return { skip: false, origin: /** @type {const} */ ('plugin') }
    const open = tracker.openTurn(sid)
    return { skip: false, origin: open?.origin === 'user' ? /** @type {const} */ ('user') : /** @type {const} */ ('other') }
  }

  const extractText = (/** @type {any} */ content) => dsh.extractTextContent(content ?? [], { separator: '' })

  const relay = createRelayCollector({
    channelOf: (sid) => channelOfSession(sid),
    turnInfo: relayTurnInfo,
    readTurnTexts: (sid, turn) => {
      try {
        return turnTextsFromLog(svc('agents').get(sid)?.session.snapshotEvents(), turn, extractText)
      } catch {
        return null
      }
    },
    extractText,
    now,
    newId: () => `rl_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
    onRelay: (r, info) => {
      void deliverRelay(r, info)
    },
  })

  /** True when today's budget is used up: reports that would wake the main conversation wait in the queue. */
  const budgetSpent = () => dailyStatus(store.getState().usage, cfg().budgetDaily, now(), tz).remaining <= 0

  /**
   * Put relays into the main conversation as a notice: steered (visible at
   * the next step; wakes it when idle), or, when quiet (guard-stopped or
   * td_nothing_new turns), injected without waking.
   * @param {any} main
   * @param {import('./core/types.js').TdRelay[]} relays
   * @param {{dropped?:number, quiet?:boolean}} [opts]
   */
  function sendRelays(main, relays, { dropped = 0, quiet = false } = {}) {
    const lang = language()
    const missing = new Set(relays.map((r) => r.channelId).filter((id) => { const c = store.getChannel(id); return Boolean(c && !c.deleted && missingHowToUse(c)) }))
    const text = renderRelayMessage({ relays, dropped, tz, missingHowToUse: missing })
    const message = dsh.createUserMessage({ content: [{ type: 'text', text }], source: { kind: MESSAGE_SOURCE_KIND, form: 'notice', summary: relaySummary(relays, lang) } })
    armMain(main)
    if (quiet) main.inject(message)
    else main.steer(message)
    return quiet ? 'injected' : 'steered'
  }

  /**
   * Deliver one channel turn's result: to the valid main conversation at once
   * (not held back by the user-activity yield), otherwise into the persistent
   * queue that the next main conversation's configuration request carries.
   * @param {import('./core/types.js').TdRelay} r
   * @param {{guardStopped:boolean, nothingNew?:boolean}} info
   */
  async function deliverRelay(r, info) {
    // Kept with the relay: a guard-stopped or td_nothing_new turn is delivered without waking, even later from the queue.
    const quiet = info.guardStopped || Boolean(info.nothingNew)
    const relayRec = quiet ? { ...r, quiet: true } : r
    try {
      const st = /** @type {any} */ (store.getState())
      // While the configuration request is owed but not yet running, reports wait for it; once its turn runs they go straight in.
      const kickoffOwed = Boolean(st.kickoffPending) && !kickoffTurnRunning
      // A report that would wake the main conversation waits in the (persisted) queue while the budget is used up.
      if (stopped || !cfg().enabled || mainBinding().state !== 'ok' || kickoffOwed || (st.pendingRelays ?? []).length || (!quiet && budgetSpent())) {
        await ops.queueRelayOp(store, relayRec)
        if (!stopped && mainBinding().state === 'ok' && !st.kickoffPending && cfg().enabled) void flushPendingRelays()
        return
      }
      const main = await liveMain()
      // The check before a wake: an idle main conversation may be compacted first; a running one is steered at once.
      try {
        await compactMainIfDue(main)
      } catch (err) {
        logger.warn?.(`[task-discovery] compaction before a relay failed: ${msg(err)}`)
      }
      sendRelays(main, [r], { quiet })
    } catch (err) {
      logger.warn?.(`[task-discovery] relaying a turn of ${r.channelId} failed (${msg(err)}); queued`)
      await ops.queueRelayOp(store, relayRec).catch(() => {})
    }
  }

  /**
   * Tell the main conversation that a channel script was stopped by the
   * command allowlist (same delivery as a channel report).
   * @param {{channelId:string, scriptId:string, error:string}} args
   */
  async function notifyScriptBlocked({ channelId, scriptId, error }) {
    const ch = store.getChannel(channelId)
    if (!ch) return
    const text = `Script "${scriptId}" of this channel was stopped: ${error}\nIts findings are not collected until the command is allowed (td_cli_allow, only when it changes no outside state) or the script is changed (td_channel_upsert).`
    /** @type {import('./core/types.js').TdRelay} */
    const r = { id: `rl_${randomUUID().replace(/-/g, '').slice(0, 12)}`, channelId, name: ch.name, at: now(), text, error: null, origin: 'plugin', kind: 'script-blocked' }
    await deliverRelay(r, { guardStopped: false })
  }

  /**
   * Split relays into messages of at most about RELAY_BATCH_CHARS characters,
   * quiet ones (to be injected) apart from the others.
   * @param {any[]} relays
   */
  function relayBatches(relays) {
    /** @type {{quiet:boolean, relays:any[]}[]} */
    const out = []
    for (const quiet of [false, true]) {
      let cur = /** @type {any[]} */ ([])
      let size = 0
      for (const r of relays.filter((x) => Boolean(x.quiet) === quiet)) {
        const n = String(r.text ?? '').length + 300
        if (cur.length && size + n > RELAY_BATCH_CHARS) {
          out.push({ quiet, relays: cur })
          cur = []
          size = 0
        }
        cur.push(r)
        size += n
      }
      if (cur.length) out.push({ quiet, relays: cur })
    }
    return out
  }

  let flushing = false
  /**
   * Deliver the queued relays to the valid main conversation (not while a
   * configuration request is owed: that message carries them).
   * @returns {Promise<'none'|'held'|'steered'|'injected'>}
   */
  async function flushPendingRelays() {
    if (flushing) return 'held'
    flushing = true
    try {
      const st = /** @type {any} */ (store.getState())
      const q = Array.isArray(st.pendingRelays) ? st.pendingRelays : []
      const dropped = Number(st.pendingRelaysDropped ?? 0)
      if (!q.length && !dropped) return 'none'
      if (stopped || !cfg().enabled || mainBinding().state !== 'ok' || st.kickoffPending) return 'held'
      // While the budget is used up only quiet reports go in; the others stay queued.
      const spent = budgetSpent()
      const batches = relayBatches(q)
      if (!batches.length) batches.push({ quiet: false, relays: [] })
      const send = batches.filter((b) => b.quiet || !spent)
      if (!send.length) return 'held'
      const main = await liveMain()
      /** @type {'none'|'steered'|'injected'} */
      let how = 'none'
      for (const [i, b] of send.entries()) {
        // The dropped count goes with the first waking message (kept while the budget is used up).
        const told = i === 0 && !spent ? dropped : 0
        const r = sendRelays(main, b.relays, { dropped: told, quiet: b.quiet })
        if (how !== 'steered') how = r
        await ops.takeRelaysOp(store, { ids: b.relays.map((/** @type {any} */ x) => x.id), droppedTold: told })
      }
      return how
    } catch (err) {
      logger.warn?.(`[task-discovery] delivering queued channel reports failed: ${msg(err)}`)
      return 'held'
    } finally {
      flushing = false
    }
  }

  // ---------------------------------------------------------------------------
  // compaction and status

  /** @param {'main'|string} target */
  function liveAgentOf(target) {
    if (target === 'main') {
      const sid = mainId()
      return sid ? svc('agents').get(sid) : undefined
    }
    const sid = store.getChannel(target)?.sessionId
    return sid ? svc('agents').get(sid) : undefined
  }

  /** Last compaction outcome (diagnostics). @type {Map<string, {at:number, result:any}>} */
  const compactLog = new Map()

  /** In-flight compaction of the main conversation (relays wait for it). @type {Promise<unknown>|null} */
  let mainCompaction = null

  /**
   * Compact the main conversation now (channel conversations compact
   * automatically). Whether it is due is decided by the caller
   * (compactMainIfDue); a manual request compacts unconditionally.
   * @param {'main'|string} target
   */
  async function compact(target) {
    if (target !== 'main') return { ok: false, compacted: false, error: 'channel conversations compact automatically' }
    const token = reserve('main')
    if (!token) return { ok: false, compacted: false, error: 'agent busy' }
    try {
      const job = doCompactMain()
      mainCompaction = job
      const res = await job.finally(() => { if (mainCompaction === job) mainCompaction = null })
      compactLog.set(target, { at: now(), result: res })
      return res
    } finally {
      release('main', token)
    }
  }

  async function doCompactMain() {
    try {
      const agent = liveAgentOf('main')
      if (!agent) return { ok: false, compacted: false, error: 'agent not in memory' }
      if (!idleNow(agent)) return { ok: false, compacted: false, error: 'agent busy' }
      const engine = svc('agentPresets').serviceFor(agent, 'compaction')
      if (!engine?.compactNow) return { ok: false, compacted: false, error: 'no compaction service for this agent' }
      const result = await engine.compactNow(agent, AbortSignal.timeout(COMPACT_TIMEOUT_MS))
      if (result) {
        saveUsage({ calls: 1 })
        await ops.patchStateRuntimeOp(store, { mainLastCompactedAt: now() }).catch(() => {})
      }
      return { ok: true, compacted: Boolean(result) }
    } catch (err) {
      logger.warn?.(`[task-discovery] compaction of main failed: ${msg(err)}`)
      return { ok: false, compacted: false, error: msg(err) }
    }
  }

  /** @param {'main'|string} target */
  function contextTokens(target) {
    return contextInfo(target).tokens
  }

  /**
   * Context size and the model's context window of a live conversation
   * (tokenMeter); null where unknown or not in memory.
   * @param {'main'|string} target
   * @returns {{tokens:number|null, window:number|null}}
   */
  function contextInfo(target) {
    try {
      const agent = liveAgentOf(target)
      if (!agent) return { tokens: null, window: null }
      const p = svc('tokenMeter')?.contextPressure?.(agent.session)
      return {
        tokens: typeof p?.pressureTokens === 'number' ? p.pressureTokens : null,
        window: typeof p?.contextWindow === 'number' && p.contextWindow > 0 ? p.contextWindow : null,
      }
    } catch {
      return { tokens: null, window: null }
    }
  }

  /**
   * Load the main conversation into memory (no model call) so its context
   * size can be read before a wake.
   */
  async function ensureMainLive() {
    const agent = await liveMain()
    armMain(agent)
    return agent
  }

  /**
   * The check before a wake: compact the main conversation when it is idle
   * and compactionDecision says so (plugin-started compaction).
   * @param {any} agent live main agent
   * @returns {Promise<{compacted:boolean, reason:string|null, windowUnknown?:boolean}>}
   */
  async function compactMainIfDue(agent) {
    if (mainCompaction) {
      await mainCompaction.catch(() => {})
      return { compacted: false, reason: 'in-progress' }
    }
    const c = cfg()
    const st = store.getState()
    const info = contextInfo('main')
    const d = compactionDecision({
      inMemory: Boolean(agent), idle: !reserved.has('main') && idleNow(agent),
      lastActivityAt: st.mainLastActivityAt, lastCompactedAt: st.mainLastCompactedAt,
      contextTokens: info.tokens, contextWindow: info.window,
      idleCompactMin: c.idleCompactMin, compactMinTokens: c.compactMinTokens, compactMinPercent: c.compactMinPercent, now: now(),
    })
    if (!d.due) return { compacted: false, reason: d.reason }
    if (d.windowUnknown) logger.info?.('[task-discovery] main context window unknown: compacting by the other conditions only')
    const res = await compact('main')
    return { compacted: Boolean(res?.compacted), reason: null, ...(d.windowUnknown ? { windowUnknown: true } : {}) }
  }

  function mainStatus() {
    const b = mainBinding()
    const agent = b.sessionId && b.state === 'ok' && ready ? svc('agents').get(b.sessionId) : undefined
    return {
      exists: b.state === 'ok',
      ok: b.state === 'ok',
      state: b.state,
      live: Boolean(agent),
      idle: !reserved.has('main') && (agent ? idleNow(agent) : true),
      // A time in the future (clock moved back) reads as now.
      lastUserMessageAt: lastUserMessageAt === null ? null : Math.min(lastUserMessageAt, now()),
    }
  }

  /** @param {string} channelId */
  function channelStatus(channelId) {
    const ch = store.getChannel(channelId)
    const agent = ch?.sessionId && ready ? svc('agents').get(ch.sessionId) : undefined
    return {
      sessionId: ch?.sessionId ?? null,
      session: channelSessionState(ch),
      live: Boolean(agent),
      idle: !reserved.has(keyOf(channelId)) && !sessionLocks.has(channelId) && (agent ? idleNow(agent) : !tracker.busy(ch?.sessionId ?? '')),
    }
  }

  /**
   * The channel's conversation, created first when it has none usable
   * (POST /channels/:id/open). null when it cannot be created now.
   * @param {import('./core/types.js').TdChannel} ch
   */
  async function openChannel(ch) {
    try {
      return { sessionId: (await ensureChannelSession(ch.id)).sessionId }
    } catch (err) {
      logger.warn?.(`[task-discovery] opening the conversation of ${ch.id} failed: ${msg(err)}`)
      return null
    }
  }

  function problems() {
    /** @type {{code:string, message:string}[]} */
    const out = []
    const pe = presets.error()
    if (pe) out.push({ code: 'preset-failed', message: pe })
    if (startError) out.push({ code: 'preset-failed', message: startError })
    const c = cfg()
    for (const [label, ref] of /** @type {[string, any][]} */ ([['main', c.mainModel], ['channel', c.channelModel]])) {
      if (ref && models.loaded() && !models.isAvailable(ref)) out.push({ code: 'model-unavailable', message: `The ${label} model ${ref.provider}/${ref.model} is not available.` })
    }
    return out
  }

  /** Facts for computeConfigState (routes /status and /items). */
  function facts() {
    const pe = presets.error() ?? startError
    return {
      presetFailed: Boolean(pe),
      presetError: pe,
      modelAvailable: (/** @type {any} */ ref) => models.isAvailable(ref),
      mainState: mainBinding().state,
    }
  }

  function ownSessionIds() {
    const ids = new Set()
    const sid = mainId()
    if (sid) ids.add(sid)
    for (const c of store.listChannels()) if (c.sessionId) ids.add(c.sessionId)
    return [...ids]
  }

  // ---------------------------------------------------------------------------
  // lifecycle

  async function loadModules() {
    if (deps.dshModules) {
      Object.assign(dsh, deps.dshModules)
      return
    }
    // A package that cannot be imported leaves its exports missing; start() reports them.
    // extractTextContent is exported by the /message subpath only, not the package root.
    const specs = ['@deepseek-ai/dsh-tools', '@deepseek-ai/dsh-tools/pipeline', '@deepseek-ai/dsh-llm', '@deepseek-ai/dsh-llm/message', '@deepseek-ai/dsh-user-approval', '@deepseek-ai/dsh-sandbox-policy']
    const [tools, pipeline, llm, message, approval, sandbox] = await Promise.all(specs.map((s) => import(s).catch(() => null)))
    Object.assign(dsh, {
      defineTool: tools?.defineTool,
      AgentToolRegistry: pipeline?.AgentToolRegistry,
      createUserMessage: llm?.createUserMessage,
      extractTextContent: message?.extractTextContent,
      setApprovalPolicy: approval?.setApprovalPolicy,
      setSandboxMode: sandbox?.setSandboxMode,
    })
  }

  /** What the runtime needs from DSH and does not have (empty when everything is there). */
  function missingDsh() {
    return [
      ...REQUIRED_MODULES.filter((k) => typeof dsh[k] !== 'function'),
      ...REQUIRED_SERVICES.filter((n) => !svc(n)).map((n) => `service ${n}`),
    ]
  }

  /** @param {()=>void} fn */
  const guard = (fn) => {
    try {
      fn()
    } catch (err) {
      logger.warn?.(`[task-discovery] ${msg(err)}`)
    }
  }

  async function start() {
    if (started || stopped) return
    started = true
    await loadModules()
    if (stopped) return
    // Checked once: everything below uses these modules and services directly.
    const missing = missingDsh()
    if (missing.length) {
      startError = `DSH modules or services unavailable: ${missing.join(', ')}`
      // A service may come up after this plugin (DSH start order): start once everything is there.
      if (REQUIRED_MODULES.every((k) => typeof dsh[k] === 'function')) {
        logger.info?.(`[task-discovery] ${startError}; waiting for them`)
        const off = ctx.on('internal/service', () => {
          if (stopped) return off()
          if (missingDsh().length) return
          off()
          startError = null
          started = false
          void start()
        })
        disposers.push(off)
      } else logger.warn?.(`[task-discovery] ${startError}; the agent runtime does not start`)
      return
    }
    await presets.sync(cfg().channelModel)
    models.refresh()

    disposers.push(config.subscribe((c, changed) => {
      guard(() => {
        if (changed.includes('channelModel')) {
          void presets.sync(c.channelModel)
          for (const ch of store.listChannels()) if (!ch.model) syncChannelModel(ch.id)
        }
        if (changed.includes('mainModel')) void syncMainModel()
        if (changed.includes('channelModel') || changed.includes('mainModel')) models.refresh()
        // Switched back on, or configured: missing conversations, queued channel reports.
        if (['channelModel', 'mainModel', 'enabled'].some((k) => changed.includes(k)) && c.enabled && c.mainModel && c.channelModel) {
          void ensureMissingSessions()
          void flushPendingRelays()
        }
        scheduleStandingRefresh()
      })
    }))

    // Main-agent tools: an AgentToolRegistry included once; tools appear only
    // for the agent we set them on, and are re-set whenever it is (re)created.
    {
      const toolsSvc = svc('tools')
      const registry = new dsh.AgentToolRegistry()
      const specs = mainToolSpecs({
        store, config, now, tz,
        turnSource: currentTurnSource,
        isUserTurn,
        channelDirs,
        ensureChannelDirs,
        runChannelScripts: (id) => runChannelScripts(id),
        trialWake: (id) => (deps.trialWake ? deps.trialWake(id) : { woken: false, reason: 'unavailable' }),
        ensureChannelSession: async (id) => (await ensureChannelSession(id)).sessionId,
        // What the main conversation can see is what a channel can be given (the channel's own tools aside).
        // Read from the global registry as well as the main conversation's own view, so that a
        // restriction of the main conversation's tools never hides what a channel can be given.
        listTools: () => {
          const agent = liveAgentOf('main')
          /** @type {Map<string, {name:string, description:string}>} */
          const byName = new Map()
          const add = (/** @type {any[]} */ list) => {
            for (const t of list ?? []) if (t?.name && !byName.has(String(t.name))) byName.set(String(t.name), { name: String(t.name), description: String(t.description ?? '') })
          }
          try {
            add(toolsSvc.getAll())
          } catch {
            /* no global root */
          }
          if (agent) add(toolsSvc.getAll(agent))
          if (!byName.size) return agent ? [] : null
          // The main preset's own tools (td_*, schedule_*) are not available to channels.
          return [...byName.values()].filter((t) => !MAIN_ONLY_TOOL_RE.test(t.name))
        },
        channelSessionState: (id) => channelSessionState(store.getChannel(id)),
        askChannel: (id, q, signal) => askChannel(id, q, signal),
        deleteChannel: (id, opts) => deleteChannel(id, opts),
        moveScripts: (args) => moveScripts(args),
        listWorkspaces: async () => (deps.listWorkspaces ? await deps.listWorkspaces() : []),
        conversation,
        investigate: (args) => investigate(args),
      })
      for (const spec of specs) disposers.push(registry.register(toDshTool(spec)))
      disposers.push(toolsSvc.include(registry))
      mainRegistry = registry
    }
    ready = true

    // An investigation conversation left by a crash or reload is archived (its lead went back to open on load).
    const leftover = /** @type {any} */ (store.getState()).investigationSessionId
    if (typeof leftover === 'string' && leftover) {
      void Promise.resolve(svc('workspaceRegistry')?.archiveSession?.(leftover, { stopActivity: true }))
        .catch((err) => logger.warn?.(`[task-discovery] archiving the leftover investigation conversation ${leftover} failed: ${msg(err)}`))
        .then(() => store.transact((tx) => { /** @type {any} */ (tx.state).investigationSessionId = null }, { silent: true }))
        .catch(() => {})
    }

    // Every other conversation sees which sources are connected and how to reach them.
    disposers.push(svc('systemPrompt').context({
      name: 'task-discovery:sources',
      order: 230,
      interpolate: false,
      // Kept when optional runtime context is switched off: the sources are needed wherever work is done.
      required: true,
      text: (/** @type {any} */ ac) => (ac?.session?.id && ownSessionIds().includes(ac.session.id) ? '' : renderSourcesContext(store.listChannels())),
    }))

    guard(() => {
      const offCreated = ctx.on('agent/created', (/** @type {any} */ payload) => {
        guard(() => {
          const agent = payload?.agent
          armMain(agent)
          armChannel(agent)
          void armDescendant(agent)
          // An approval switch left by a crash is undone when its session comes up.
          void restorePendingApproval(agent)
          const h = agent.session.header
          if (h.parentSession) tracker.attach(agent.id, { parentSession: h.parentSession, origin: h.origin ?? null, createdAt: h.createdAt ?? null })
        })
      })
      const offDisposed = ctx.on('agent/disposed', (/** @type {any} */ payload) => {
        guard(() => {
          const agent = payload?.agent
          const id = agent?.id
          if (id && armed.get(id)?.agent === agent) armed.delete(id)
          const arm = id ? channelArms.get(id) : undefined
          if (arm && arm.agent === agent) {
            channelArms.delete(id)
            runArmDisposers(arm)
          }
          if (id) tracker.forgetSession(id)
          if (id) relay.forget(id)
        })
      })
      const offPreStep = ctx.on('agent/pre-step', async (/** @type {any} */ payload, /** @type {any} */ next) => {
        try {
          // A disabled channel's conversation does not run: stopped before any model call.
          const blocked = blockedChannelOf(payload)
          if (blocked) {
            logger.info?.(`[task-discovery] channel ${blocked.id} is disabled: its turn was stopped before any model call`)
            return { kind: 'reject' }
          }
        } catch (err) {
          logger.warn?.(`[task-discovery] disabled-channel check failed: ${msg(err)}`)
        }
        try {
          await onMainPreStep(payload)
        } catch (err) {
          logger.warn?.(`[task-discovery] unattended-turn check failed: ${msg(err)}`)
        }
        return next()
      })
      const offEvent = ctx.on('session/event', onSessionEvent)
      const rebind = () => {
        void refreshBinding()
      }
      const later = (/** @type {number} */ ms) => {
        if (stopped) return
        const t = setTimeout(() => {
          rebindTimers.delete(t)
          if (!stopped) rebind()
        }, ms)
        t.unref?.()
        rebindTimers.add(t)
      }
      const offArchived = ctx.on('workspace/session-archived', (/** @type {any} */ r) => { if (r?.sessionId === mainId()) later(0) })
      const offUnarchiving = ctx.on('workspace/session-unarchiving', (/** @type {any} */ r) => {
        // Fired before the session leaves the archive set: re-check a few times.
        if (r?.sessionId !== mainId()) return
        for (const ms of [200, 1_000, 3_000]) later(ms)
      })
      const offDomain = ctx.on('domain/changed', (/** @type {any} */ change) => { if (change?.domain === 'workspace') later(0) })
      disposers.push(() => {
        for (const t of rebindTimers) clearTimeout(t)
        rebindTimers.clear()
      })
      disposers.push(offCreated, offDisposed, offPreStep, offEvent, offArchived, offUnarchiving, offDomain)
    })
    guard(() => {
      for (const a of svc('agents').list()) {
        armMain(a)
        armChannel(a)
        void restorePendingApproval(a)
      }
    })

    // Channel changes: apply changed settings to live conversations, sync a changed model.
    disposers.push(store.subscribe((change) => {
      guard(() => {
        for (const id of change.channels) {
          const ch = store.getChannel(id)
          // Live conversation: apply changed settings now.
          for (const arm of channelArms.values()) {
            if (arm.channelId !== id) continue
            try {
              refreshChannel(arm)
              void registerRoots(arm)
            } catch (err) {
              logger.warn?.(`[task-discovery] refreshing channel conversation ${id} failed: ${msg(err)}`)
            }
          }
          // A no-op when the conversation already uses the channel's model.
          if (ch && !ch.deleted) syncChannelModel(id)
        }
        scheduleStandingRefresh()
      })
    }))

    // Time guard of plugin turns and the main binding re-check.
    const guardTimer = setInterval(() => guard(() => tracker.tick()), GUARD_TICK_MS)
    guardTimer.unref?.()
    disposers.push(() => clearInterval(guardTimer))
    const bindTimer = setInterval(() => void refreshBinding(), BINDING_RECHECK_MS)
    bindTimer.unref?.()
    disposers.push(() => clearInterval(bindTimer))
    disposers.push(() => {
      if (standingTimer) clearTimeout(standingTimer)
      standingTimer = null
    })

    await refreshBinding()
    void initLastUserMessage()
    void refreshStanding()
    void ensureMissingSessions()
    void flushPendingRelays()
  }

  async function stop() {
    if (stopped) return
    stopped = true
    for (const rec of tracker.all()) {
      if (rec.turn === null) tracker.abandon(rec, 'plugin stopping')
      else {
        // Unattended turns belong to the main conversation; only plugin-started ones are cancelled.
        if (!rec.meta?.unattended) cancelSession(rec.sessionId, PLUGIN_STOP_REASONS.stopping)
        tracker.finish(rec, { kind: 'aborted', reason: { kind: 'hook', reason: 'plugin stopping' } })
      }
    }
    // The finished records put a switched approval back in their end hook (turnEnded).
    // Let conversations being created finish (bounded): their records are written first.
    if (sessionLocks.size) await withTimeout(Promise.allSettled([...sessionLocks.values()]), STOP_CREATION_WAIT_MS)
    for (const id of new Set([...channelArms.values()].map((a) => a.channelId))) releaseChannel(id)
    for (const id of [...armed.keys()]) disarm(id)
    for (const d of disposers.splice(0).reverse()) {
      try {
        d()
      } catch {
        /* ignore */
      }
    }
    mainRegistry = null
    await presets.stop()
  }

  return {
    start,
    stop,
    /** Test hooks. */
    tickForTest: () => tracker.tick(),
    currentTurnSourceForTest: () => currentTurnSource(),
    isUserTurnForTest: () => isUserTurn(),
    standingTextForTest: async () => {
      await refreshStanding()
      return standingText
    },
    /** Unregister the presets now (first step of a shutdown); stop() repeats it harmlessly. */
    stopPresets: () => presets.stop(),
    problems,
    facts,
    listModels: () => models.list(),
    isModelAvailable: (/** @type {{provider:string, model:string}} */ sel) => models.isAvailable(sel),
    mainBinding,
    refreshBinding,
    openMain,
    createMain,
    mainStatus,
    channelStatus,
    openChannel,
    ensureChannelSession,
    ensureMissingSessions,
    channelSessionState: (/** @type {string} */ id) => channelSessionState(store.getChannel(id)),
    deleteChannel,
    moveScripts,
    askChannel,
    flushPendingRelays,
    /** The scheduler's per-channel lock (scripts, wakes, moves and deletions do not overlap). @param {any} fn */
    setChannelLock: (/** @type {any} */ fn) => { if (typeof fn === 'function') channelLock = fn },
    wakeChannel,
    deliverToMain,
    investigate,
    /** Lead being investigated now, or null. */
    investigationRunning: () => (investigation ? { ...investigation } : null),
    notifyScriptBlocked,
    ensureMainLive,
    compactMainIfDue,
    contextInfo,
    compact,
    contextTokens,
    releaseChannel,
    ownSessionIds,
    channelDirs,
    workspaceDir,
    /** Tool names currently visible to a session's live agent (diagnostics). @param {string} sessionId */
    toolNamesOf(sessionId) {
      const agent = svc('agents').get(sessionId)
      return agent ? svc('tools').getAll(agent).map((/** @type {any} */ t) => t.name) : null
    },
    /** Current approval policy of a live session (diagnostics). @param {string} sessionId */
    approvalOf(sessionId) {
      const agent = svc('agents').get(sessionId)
      return agent ? { effective: approvalOf(agent.session), override: svc('approval').overrideOf(agent.session) ?? null } : null
    },
    language,
    compactLog: () => Object.fromEntries(compactLog),
    /** Registry rows of our presets, with activation diagnostics (diagnostics). */
    async presetRows() {
      const list = await svc('agentPresets').list()
      return list.filter((/** @type {any} */ p) => p.id === MAIN_PRESET_ID || p.id === CHANNEL_PRESET_ID)
    },
  }
}
