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
import { dailyStatus, systemTzOffset } from './core/budget.js'
import { buildMainWakeContext, renderBudgetContext, renderStandingContext } from './core/wake.js'
import { createPresetManager, MAIN_PRESET_ID, CHANNEL_PRESET_ID } from './presets.js'
import { createModelCatalog } from './models.js'
import {
  CHANNEL_ROLE_SECTION, MAIN_ROLE_SECTION, MESSAGE_SOURCE_KIND, WRAP_UP_NOTICE,
  relaySummary, renderChannelAskMessage, renderChannelInstructions, renderChannelWakeMessage, renderMainWakeMessage, renderMainContext,
  renderRelayMessage, resolveOutputLanguage,
} from './prompts.js'
import { createRelayCollector, turnTextsFromLog, describeTurnEnd, PLUGIN_STOP_REASONS } from './relay.js'
import { createStateGuard, declaresMarkRead } from './state-guard.js'
import { labels } from './labels.js'
import { compactionDecision } from './core/due.js'
import { activeRules } from './core/cli-allow.js'
import { busyResult, channelToolFilter, isUserTypedMessage, lastUserMessageTime, newTurnMeter, turnSourceOf, usageDelta, wakeResult } from './turns.js'
import { mainToolSpecs, MAIN_TOOL_NAMES } from './tools-main.js'
import { sessionReadTools } from './tools-channel.js'
import { createTurnTracker, createHeaderIndex, isOwnerMessage, openTurnFromLog, MAX_DEPTH } from './turn-tracker.js'

export { MAIN_PRESET_ID, CHANNEL_PRESET_ID }

const GUARD_TICK_MS = 15_000
const END_GRACE_MS = 60_000
const IDLE_WAIT_MS = 15_000
const COMPACT_TIMEOUT_MS = 10 * 60_000
const LOCALE_TTL_MS = 60_000
const BINDING_RECHECK_MS = 60_000
const STANDING_DEBOUNCE_MS = 1_000
/** A plugin model-selection mark is forgotten after this long (no event came). */
const OWN_SELECTION_TTL_MS = 60_000
/** How long stop() waits for channel conversations being created. */
const STOP_CREATION_WAIT_MS = 15_000
/** Inbox items that are context for the next step, not input: they do not make an idle agent busy. */
const CONTEXT_SOURCE_KINDS = new Set(['working-directory', 'runtime-context', 'time-context', 'task-discovery'])
/** Tools only the main conversation has (its preset or the plugin): never offered to channels. */
export const MAIN_ONLY_TOOL_RE = /^(td_|schedule_)/
/** Characters of channel reports per message when queued reports are delivered. */
const RELAY_BATCH_CHARS = 32_000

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

  /** @param {string} name */
  const svc = (name) => {
    try {
      return ctx.get?.(name)
    } catch {
      return undefined
    }
  }

  const presets = createPresetManager({ getPresets: () => svc('agentPresets'), logger })
  const models = createModelCatalog({ getSessionController: () => svc('sessionController'), logger, now })

  /** Lazily imported DSH modules. @type {{defineTool?:Function, AgentToolRegistry?:any, createUserMessage?:Function, extractTextContent?:Function, setApprovalPolicy?:Function, setSandboxMode?:Function}} */
  const dsh = {}
  /** @type {string[]} */
  const importErrors = []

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
  /** Model selections the plugin itself is making, by session id (to tell them from the user's); marks expire. @type {Map<string, {provider:string, model:string, at:number}[]>} */
  const ownSelections = new Map()
  /** Channel model switches that could not be applied yet (applied when the conversation next comes up). @type {Map<string, {provider:string, model:string}>} */
  const pendingModel = new Map()
  /** Last known per-channel model (to detect changes from store notifications). @type {Map<string, string>} */
  const channelModelSeen = new Map()

  /** @type {number|null} */
  let lastUserMessageAt = null
  let started = false
  let stopped = false
  /** @type {{at:number, value:string|null}|null} */
  let localeCache = null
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
    if (localeCache && now() - localeCache.at < LOCALE_TTL_MS) return localeCache.value
    /** @type {string|null} */
    let value = null
    try {
      const settings = svc('settings')
      const list = typeof settings?.describe === 'function' ? settings.describe() : []
      for (const d of list) {
        const ns = String(d?.ns ?? '')
        if (ns === 'locale' || ns.endsWith(':locale')) {
          const pref = d?.value?.preference
          if (typeof pref === 'string' && pref) value = pref
        }
      }
    } catch {
      value = null
    }
    localeCache = { at: now(), value }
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
    const gone = () => store.getChannel(channelId)?.deleted === true
    if (gone()) return
    const d = channelDirs(channelId)
    await mkdir(d.scripts, { recursive: true })
    await mkdir(d.state, { recursive: true })
    // Deleted meanwhile: do not leave an empty directory behind.
    if (gone()) await removeChannelDir(channelId).catch(() => {})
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
    if (!dsh.createUserMessage) throw new Error('@deepseek-ai/dsh-llm is not available')
    return dsh.createUserMessage({ content: [{ type: 'text', text }], source: { kind: MESSAGE_SOURCE_KIND, ...(notice ? { notice } : {}) } })
  }

  /**
   * Wrap a plain tool spec with DSH defineTool; the body never throws
   * anything but an Error carrying a short message.
   * @param {import('./tools-channel.js').ToolSpec} spec
   */
  function toDshTool(spec) {
    if (!dsh.defineTool) throw new Error('@deepseek-ai/dsh-tools is not available')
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

  /** @param {string} sid @param {{provider:string, model:string}} sel @returns {{provider:string, model:string, at:number}} the mark */
  function markOwnSelection(sid, sel) {
    const t = now()
    const list = (ownSelections.get(sid) ?? []).filter((m) => t - m.at < OWN_SELECTION_TTL_MS)
    const mark = { provider: sel.provider, model: sel.model, at: t }
    list.push(mark)
    ownSelections.set(sid, list.slice(-4))
    return mark
  }

  /** Remove a mark whose selection did not happen. @param {string} sid @param {object} mark */
  function dropOwnSelection(sid, mark) {
    const list = ownSelections.get(sid)
    if (!list) return
    const rest = list.filter((m) => m !== mark)
    if (rest.length) ownSelections.set(sid, rest)
    else ownSelections.delete(sid)
  }

  /** @param {string} sid @param {any} data @returns {boolean} true when the plugin made this selection (unexpired mark) */
  function consumeOwnSelection(sid, data) {
    const list = ownSelections.get(sid)
    if (!list) return false
    const t = now()
    const live = list.filter((m) => t - m.at < OWN_SELECTION_TTL_MS)
    const i = live.findIndex((m) => m.provider === data?.provider && m.model === data?.model)
    if (i >= 0) live.splice(i, 1)
    if (live.length) ownSelections.set(sid, live)
    else ownSelections.delete(sid)
    return i >= 0
  }

  /** @param {any} agent @param {{provider:string, model:string}|null} sel */
  function selectModel(agent, sel) {
    if (!sel || !agent) return
    try {
      const cur = agent.model?.current?.()
      if (cur && cur.provider === sel.provider && cur.model === sel.model) return
      const mark = markOwnSelection(agent.id, sel)
      try {
        agent.model?.select?.({ provider: sel.provider, model: sel.model })
      } catch (err) {
        dropOwnSelection(agent.id, mark)
        throw err
      }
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
      const h = svc('agents')?.get(sid)?.session?.header
      return h ? { parentSession: h.parentSession ?? null, origin: h.origin ?? null, createdAt: typeof h.createdAt === 'number' ? h.createdAt : null } : undefined
    },
    list: () => svc('sessionPersistence')?.list?.(),
    now,
  })

  /** @param {string} sid @param {string} why */
  function cancelSession(sid, why) {
    try {
      // keepInbox: abort only the running turn; input other people queued survives.
      svc('agents')?.get(sid)?.cancel({ kind: 'hook', reason: `task-discovery: ${why}` }, { keepInbox: true })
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
    agentOf: (sid) => svc('agents')?.get(sid),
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
    isRunning: (sid) => svc('agents')?.get(sid)?.status === 'running',
    onWrapUp: (rec) => {
      try {
        svc('agents')?.get(rec.sessionId)?.inject(userMessage(WRAP_UP_NOTICE, 'wrap-up'))
      } catch (err) {
        logger.warn?.(`[task-discovery] wrap-up notice failed: ${msg(err)}`)
      }
    },
    // turn/end is observed while the session is publishing that event; a
    // session append (such as the approval restore) must wait until it is done.
    onEnd: (rec) => {
      const t = setTimeout(() => {
        try {
          rec.meta?.onEnd?.(rec)
        } catch (err) {
          logger.warn?.(`[task-discovery] turn end hook failed: ${msg(err)}`)
        }
      }, 0)
      t.unref?.()
    },
  })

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
        if (isUserTypedMessage(event) && isOwnerMessage(event.data)) lastUserMessageAt = typeof event.time === 'number' ? Math.min(event.time, now()) : now()
        if (event.type === 'turn/end' && !store.failure) ops.patchStateRuntimeOp(store, { mainLastActivityAt: now() }).catch(() => {})
      }
      if (event.type === 'model/selection' && (isMain || channel)) onModelSelection(sid, event.data, channel)
      // A channel conversation's turn the plugin did not start: metered and
      // guarded like a plugin turn unless the user opened it personally.
      if (channel && event.type === 'assistant/message' && !tracker.record(sid)) {
        const live = svc('agents')?.get(sid)
        if (live && !tracker.openTurn(sid)) knownOpenTurn(live)
        const open = tracker.openTurn(sid)
        if (open && open.origin !== 'user' && open.turn === event.data?.turn) {
          tracker.adopt({ sessionId: sid, agent: svc('agents')?.get(sid) ?? null, turn: open.turn, config: guardConfig(), meta: { source: 'channel', channelId: channel.id } })
        }
      }
      // The relay reads who started the turn before the tracker closes it.
      if (channel) {
        try {
          const rec = tracker.record(sid)
          if (rec?.meta?.source === 'ask' && typeof rec.turn === 'number') askTurns.set(`${sid}#${rec.turn}`, rec.meta)
          relay.onEvent(session, event)
        } catch (err) {
          logger.warn?.(`[task-discovery] collecting a channel turn failed: ${msg(err)}`)
        }
        // Automatic compaction of a channel conversation is a model call the plugin causes (unless the user's own turn triggered it).
        if (event.type === 'compaction/summary' && tracker.openTurn(sid)?.origin !== 'user') {
          try {
            saveUsage(usageDelta(event.data?.usage))
          } catch {
            /* ignore */
          }
        }
      }
      tracker.onEvent(session, event)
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
   * conversation. Selections the plugin made are skipped; others came from the
   * user and are written back to the plugin settings (last change wins).
   * @param {string} sid
   * @param {any} data
   * @param {import('./core/types.js').TdChannel|undefined} channel
   */
  function onModelSelection(sid, data, channel) {
    if (consumeOwnSelection(sid, data)) return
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
    channelModelSeen.set(channel.id, `${sel.provider}/${sel.model}`)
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
    const rec = tracker.adopt({ sessionId: agent.id, agent, turn, config: guardConfig(), meta: { source, onEnd: () => void restorePendingApproval(agent) } })
    if (!rec) return
    const prev = approvalOf(agent.session)
    // A record left by an earlier instance already holds the user's policy: keep it.
    const pendingRestore = /** @type {any} */ (store.getState()).approvalRestore
    if (pendingRestore?.sessionId === agent.id) {
      if (prev !== 'never' && !rec.ended) dsh.setApprovalPolicy?.(agent.session, 'never')
      return
    }
    if (prev !== 'never' && typeof dsh.setApprovalPolicy === 'function') {
      await ops.patchStateRuntimeOp(store, { approvalRestore: { sessionId: agent.id, policy: prev } })
      if (!rec.ended) dsh.setApprovalPolicy(agent.session, 'never')
      else await restorePendingApproval(agent)
    }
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
   * Wait for a registered plugin turn to end (bounded); settle it when its
   * message is never admitted.
   * @param {import('./turn-tracker.js').PluginTurn} rec
   * @param {{signal?:AbortSignal}} opts
   */
  async function awaitTurn(rec, { signal } = {}) {
    const c = cfg()
    let aborted = false
    const onAbort = () => {
      aborted = true
      cancelSession(rec.sessionId, PLUGIN_STOP_REASONS.aborted)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    try {
      const ceiling = c.guardMin * 60_000 + END_GRACE_MS * 2
      let reason = await withTimeout(rec.done, ceiling)
      if (reason === undefined && !rec.ended && rec.turn === null) {
        tracker.abandon(rec, 'not admitted before the wait limit')
        reason = rec.endReason
      } else if (reason === undefined && !rec.ended) {
        cancelSession(rec.sessionId, PLUGIN_STOP_REASONS.noTurnEnd)
        reason = await withTimeout(rec.done, END_GRACE_MS)
        // Still running: it stays a plugin turn (metered, guarded) until its turn/end.
        if (reason === undefined) return { ...wakeResult({ meter: rec.meter, reason: null, now: now(), aborted, error: 'turn did not end in time (still tracked)' }), text: rec.lastText, texts: [...rec.texts] }
      }
      const agent = svc('agents')?.get(rec.sessionId)
      if (agent) await withTimeout(Promise.resolve(agent.whenIdle?.()).catch(() => {}), IDLE_WAIT_MS)
      return { ...wakeResult({ meter: rec.meter, reason: rec.endReason ?? reason ?? null, now: now(), aborted }), text: rec.lastText, texts: [...rec.texts] }
    } catch (err) {
      return { ...wakeResult({ meter: rec.meter, reason: null, now: now(), aborted, error: msg(err) }), text: rec.lastText, texts: [...rec.texts] }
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
      rec.meta?.onEnd?.(rec)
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
      archived = Boolean(sid && registry?.archivedSessionIds?.includes(sid))
      workspaceExists = !st.mainWorkspaceId || !registry || registry.get(st.mainWorkspaceId) !== undefined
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
        const p = svc('sessionPersistence')
        if (typeof p?.stat === 'function') {
          const snap = await p.stat(sid).catch(() => null)
          logCheck = { sessionId: sid, exists: snap === undefined ? false : snap === null ? logCheck.exists : true }
        }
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
    const live = svc('agents')?.get(b.sessionId)
    if (live) return live
    const r = await svc('sessionController')?.resolveAgent?.(b.sessionId)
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
    if (!registry || !sc) throw new Error('Workspace registry or session controller is not available.')
    if (!cfg().mainModel || !cfg().channelModel) throw Object.assign(new Error('Select the main and channel models first.'), { code: 'unconfigured' })
    await refreshBinding()
    if (mainBinding().state === 'ok') throw Object.assign(new Error('The main conversation is still valid; it is not replaced.'), { code: 'main-exists' })
    const dir = await canonicalWorkspaceDir()
    const ws = (await registry.resolveByPath(dir).catch(() => undefined)) ?? (await registry.create(dir, labels(language()).workspace))
    const previous = mainId()
    if (previous) await settleApprovalFor(previous)
    const created = await sc.create({ workspaceId: ws.id, agentPreset: MAIN_PRESET_ID })
    const sid = created.sessionId
    try {
      await sc.rename({ sessionId: sid, title: labels(language()).mainTitle })
    } catch (err) {
      logger.warn?.(`[task-discovery] naming the main session failed: ${msg(err)}`)
    }
    // Pinned once when created, so it is easy to find; the user may unpin it and it is not pinned again.
    try {
      if (typeof registry.pinSession !== 'function') throw new Error('pinSession is not available')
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
    const agent = svc('agents')?.get(sid) ?? (await sc.resolveAgent(sid))?.agent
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
        const def = (svc('tools')?.getAll?.(exec?.agent ?? agent) ?? []).find((/** @type {any} */ t) => t?.name === 'email_read')
        return declaresMarkRead(def)
      },
    })
    return tools.guard(guard)
  }

  /** @param {any} session */
  function approvalOf(session) {
    const a = svc('approval')
    return a?.overrideOf?.(session) ?? a?.config?.policy ?? 'ask'
  }

  /** Attach tools, role section and standing contexts to the main session's agent. @param {any} agent */
  function armMain(agent) {
    try {
      if (stopped || !agent || agent.id !== mainId() || armed.has(agent.id)) return
      /** @type {(()=>void)[]} */
      const dispose = []
      const offGuard = installStateGuard(agent)
      if (offGuard) dispose.push(offGuard)
      if (mainRegistry) {
        mainRegistry.set(agent, [...MAIN_TOOL_NAMES])
        dispose.push(() => {
          try {
            mainRegistry?.set(agent, [])
          } catch {
            /* agent gone */
          }
        })
      }
      const sp = agent.ctx?.systemPrompt
      if (sp) {
        dispose.push(sp.section({ name: 'task-discovery:role', order: 2000, text: MAIN_ROLE_SECTION, interpolate: false }))
        dispose.push(sp.context({ name: 'task-discovery:notes', order: 960, interpolate: false, text: () => renderMainContext({ notes: store.getState().notes, language: language(), maxItems: cfg().maxItems, listCap: cfg().listCap }) }))
        dispose.push(sp.context({ name: 'task-discovery:state', order: 961, interpolate: false, text: () => standingText }))
        dispose.push(sp.context({ name: 'task-discovery:budget', order: 962, interpolate: false, text: () => budgetText() }))
      }
      armed.set(agent.id, { agent, dispose })
      if (/** @type {any} */ (store.getState()).approvalRestore && !tracker.record(agent.id)) void restorePendingApproval(agent)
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
        config: cfg(),
        now: now(),
        tz,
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
      await restorePendingApproval(agent)
      armMain(agent)
      await refreshStanding()
      const text = renderMainWakeMessage({ source: input.source, wakeContext: input.wakeContext, firstDiscovery: Boolean(input.firstDiscovery), kickoff: input.kickoff ?? null, lang: language(), tz })
      const session = agent.session
      const prev = approvalOf(session)
      const needSwitch = prev !== 'never' && typeof dsh.setApprovalPolicy === 'function'
      // Persist the switch before making it: a crash mid-turn must not leave the
      // user's session at never.
      if (needSwitch) await ops.patchStateRuntimeOp(store, { approvalRestore: { sessionId: agent.id, policy: prev } })
      const res = await runTurn(agent, text, {
        signal: input.signal,
        meta: {
          source: input.source,
          onEnd: () => {
            if (input.kickoff) kickoffTurnRunning = false
            if (needSwitch) void restorePendingApproval(agent)
            ops.patchStateRuntimeOp(store, { mainLastActivityAt: now() }).catch(() => {})
          },
        },
        beforeSend: () => {
          if (needSwitch) dsh.setApprovalPolicy?.(session, 'never')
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
   * @param {any} agent live agent of the session named in the record
   */
  async function restorePendingApproval(agent) {
    try {
      const pending = /** @type {any} */ (store.getState()).approvalRestore
      if (!pending || !agent || pending.sessionId !== agent.id) return
      if (tracker.record(agent.id)) return
      if (approvalOf(agent.session) === 'never' && pending.policy !== 'never') dsh.setApprovalPolicy?.(agent.session, pending.policy)
      await ops.patchStateRuntimeOp(store, { approvalRestore: null })
    } catch (err) {
      logger.warn?.(`[task-discovery] restoring the approval policy failed: ${msg(err)}`)
    }
  }

  /**
   * Settle a leftover approval record for a session that is being replaced:
   * restore it there when it is live (or can be resumed), otherwise drop it.
   * @param {string} sessionId
   */
  async function settleApprovalFor(sessionId) {
    const pending = /** @type {any} */ (store.getState()).approvalRestore
    if (!pending || pending.sessionId !== sessionId) return
    try {
      const live = svc('agents')?.get(sessionId) ?? (await svc('sessionController')?.resolveAgent?.(sessionId).catch(() => null))?.agent
      if (live) {
        await restorePendingApproval(live)
        return
      }
    } catch {
      /* fall through */
    }
    await ops.patchStateRuntimeOp(store, { approvalRestore: null }).catch(() => {})
  }

  async function initLastUserMessage() {
    try {
      const sid = mainId()
      if (!sid) return
      const live = svc('agents')?.get(sid)
      /** @type {readonly any[]} */
      let events = []
      if (live?.session?.snapshotEvents) events = live.session.snapshotEvents()
      else {
        const q = svc('sessionQuery')
        if (q?.readSession) events = (await q.readSession(sid))?.events ?? []
      }
      const t = lastUserMessageTime(events.filter((e) => e?.type !== 'user/message' || isOwnerMessage(e.data)))
      if (t !== null && (lastUserMessageAt === null || t > lastUserMessageAt)) lastUserMessageAt = Math.min(t, now())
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
      if (stopped || !agent?.ctx) return undefined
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
      if (ch.builtin === 'conversation') {
        for (const spec of sessionReadTools({ conversation, now })) {
          arm.dispose.push(agent.ctx.tools.register(toDshTool(spec)))
          arm.ownTools.push(spec.name)
        }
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
    // Enabled again: a disabled-channel notice still waiting in the inbox would reach the next turn.
    if (ch.enabled) {
      try {
        for (const m of [...(agent.inbox?.nextStep ?? [])]) if (m?.source?.kind === MESSAGE_SOURCE_KIND && (m.source.notice === 'channel-disabled' || m.source.summary === '渠道已停用' || m.source.summary === 'Channel disabled')) agent.inbox.remove?.(m.id)
      } catch {
        /* inbox not readable */
      }
    }
    // Sandbox: workspace-write rooted at the conversation's working directory
    // (the channel's state directory), approval never.
    const policy = svc('sandboxPolicy')
    if (dsh.setSandboxMode && policy?.overrideOf?.(session) !== 'workspace-write') dsh.setSandboxMode(session, 'workspace-write')
    if (dsh.setApprovalPolicy && approvalOf(session) !== 'never') dsh.setApprovalPolicy(session, 'never')
    if (arm.restrict) {
      try {
        arm.restrict()
      } catch {
        /* ignore */
      }
      arm.restrict = null
    }
    const toolsSvc = svc('tools')
    const available = toolsSvc ? toolsSvc.getAll(agent).map((/** @type {any} */ t) => t.name) : []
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
    if (!policy?.registerWritableRoot || !ch) return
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
      if (svc('workspaceRegistry')?.archivedSessionIds?.includes(sid)) return 'archived'
    } catch {
      /* unknown: fall through */
    }
    return sessionExists.get(sid) === false ? 'missing' : 'ok'
  }

  /** Re-check that channel conversations still have a log. */
  async function refreshChannelSessions() {
    const p = svc('sessionPersistence')
    if (typeof p?.stat !== 'function') return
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
      if (svc('workspaceRegistry')?.archivedSessionIds?.includes(sid)) return 'gone'
    } catch {
      return 'unknown'
    }
    const p = svc('sessionPersistence')
    if (typeof p?.stat === 'function') {
      let snap
      try {
        snap = await p.stat(sid)
      } catch {
        return 'unknown'
      }
      if (snap === undefined) {
        sessionExists.set(sid, false)
        return 'gone'
      }
      if (snap) sessionExists.set(sid, true)
    }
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
    if (!sc) throw new Error('The session controller is not available.')
    if (ch.sessionId) {
      const usable = await sessionUsable(ch.sessionId)
      if (usable === 'unknown') throw Object.assign(new Error(`the state of the conversation ${ch.sessionId} cannot be checked now; retried later`), { code: 'retry' })
      if (usable === 'usable') {
        // An existing conversation that does not come up is retried later, never replaced (it would be orphaned).
        let live = svc('agents')?.get(ch.sessionId)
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
    const ws = registry ? await Promise.resolve(registry.resolveByPath(dir)).catch(() => undefined) : undefined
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
    const agent = svc('agents')?.get(sid) ?? (await sc.resolveAgent(sid))?.agent
    if (!agent) throw new Error(`the new conversation ${sid} cannot be opened`)
    try {
      const titles = svc('sessionTitle')
      if (titles?.rename) titles.rename(agent.session, title)
      else await sc.rename({ sessionId: sid, title })
    } catch (err) {
      logger.warn?.(`[task-discovery] naming the conversation of ${channelId} failed: ${msg(err)}`)
    }
    try {
      // The sandbox root follows the working directory: only the channel's own state directory is writable.
      await svc('workingDirectory')?.set?.(agent, channelDirs(channelId).state, AbortSignal.timeout(30_000))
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
      const recorded = ch.sessionId ? svc('agents')?.get(ch.sessionId) : undefined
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
      // Switched off during the turn: not a failure of the channel.
      if (!res.ok && /turn ended: blocked/.test(String(res.error ?? '')) && !store.getChannel(channelId)?.enabled) {
        return { ...res, ok: true, stopped: null, error: undefined, code: 'disabled-midway' }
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
    const { text: _t, texts: _x, code: _c, ...out } = await channelTurn(channelId, text, { signal: input?.signal, source: 'channel' })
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
    if (/did not end in time/.test(String(res.error ?? ''))) meta.source = 'channel'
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
      if (stopped || !agent?.ctx || !agent.session?.header?.parentSession) return
      if (channelOfSession(agent.id)) return
      const ch = await channelAncestorOf(agent.session.header.parentSession)
      if (!ch || stopped) return
      const toolsSvc = svc('tools')
      const available = toolsSvc ? toolsSvc.getAll(agent).map((/** @type {any} */ t) => t.name) : []
      const filter = channelToolFilter({ whitelist: ch.tools, shell: ch.shell, available })
      /** @type {any} */
      const restriction = {}
      if (filter.allow) restriction.allow = filter.allow
      if (filter.deny) restriction.deny = filter.deny
      if (restriction.allow || restriction.deny) agent.ctx.tools.restrict(restriction)
    } catch (err) {
      logger.warn?.(`[task-discovery] restricting a child of a channel conversation failed: ${msg(err)}`)
      try {
        agent.cancel?.({ kind: 'hook', reason: 'task-discovery: child restriction failed' })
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

  /**
   * How a stopped step of a disabled channel is made visible: 'none' (the
   * turn just ends as blocked) or 'inject' (a notice is left in the
   * conversation's inbox). Chosen from the live test; see docs/dev-notes.md.
   * @type {'none'|'inject'}
   */
  let disabledNotice = 'none'
  /** Last time a notice was left, per session (one per minute at most). @type {Map<string, number>} */
  const disabledNoticeAt = new Map()

  /** @param {any} payload */
  function onBlockedChannelStep(payload) {
    const agent = payload?.agent
    const ch = channelOfSession(agent?.id)
    logger.info?.(`[task-discovery] channel ${ch?.id} is disabled: its turn was stopped before any model call`)
    if (disabledNotice !== 'inject' || !agent || !dsh.createUserMessage) return
    const last = disabledNoticeAt.get(agent.id) ?? 0
    if (now() - last < 60_000) return
    disabledNoticeAt.set(agent.id, now())
    const text = labels(language()).channelDisabledText(ch?.name ?? '')
    try {
      agent.inject(dsh.createUserMessage({ content: [{ type: 'text', text }], source: { kind: MESSAGE_SOURCE_KIND, form: 'notice', notice: 'channel-disabled', summary: labels(language()).channelDisabled } }))
    } catch (err) {
      logger.warn?.(`[task-discovery] leaving the disabled-channel notice failed: ${msg(err)}`)
    }
  }

  /** True when this step belongs to a disabled channel's conversation (it is stopped before any model call). @param {any} payload */
  function blockedChannelStep(payload) {
    const ch = channelOfSession(payload?.agent?.id)
    return Boolean(ch && !ch.enabled)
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
      let archived = false
      if (ch.sessionId) {
        // The conversation must be archived first: otherwise it would stay usable, unrestricted and unmetered.
        const registry = svc('workspaceRegistry')
        try {
          if (registry?.archivedSessionIds?.includes(ch.sessionId)) archived = true
          else if (registry?.archiveSession) {
            if (tracker.record(ch.sessionId)) cancelSession(ch.sessionId, PLUGIN_STOP_REASONS.deleted)
            await registry.archiveSession(ch.sessionId, { stopActivity: true })
            archived = true
          }
        } catch (err) {
          logger.warn?.(`[task-discovery] archiving the conversation of ${channelId} failed: ${msg(err)}`)
          return { ok: false, code: 'archive-failed', message: `the channel's conversation could not be archived (${msg(err)}); nothing was deleted` }
        }
        if (!archived) return { ok: false, code: 'archive-failed', message: "the channel's conversation cannot be archived now; nothing was deleted" }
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
      return { ok: true, archived, filesRemoved, moved: res.moved }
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
    const live = svc('agents')?.get(ch.sessionId)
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

  const extractText = (/** @type {any} */ content) => {
    if (typeof dsh.extractTextContent === 'function') {
      try {
        return dsh.extractTextContent(Array.isArray(content) ? content : [], { separator: '' })
      } catch {
        /* fall through */
      }
    }
    return Array.isArray(content) ? content.filter((b) => b?.type === 'text').map((b) => String(b.text ?? '')).join('') : ''
  }

  const relay = createRelayCollector({
    channelOf: (sid) => channelOfSession(sid),
    turnInfo: relayTurnInfo,
    readTurnTexts: (sid, turn) => {
      try {
        return turnTextsFromLog(svc('agents')?.get(sid)?.session?.snapshotEvents?.(), turn, extractText)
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

  /**
   * Put relays into the main conversation as a notice: steered (visible at
   * the next step; wakes it when idle), or injected without waking when
   * today's budget is used up or the channel turn was stopped by the runaway
   * guard.
   * @param {any} main
   * @param {import('./core/types.js').TdRelay[]} relays
   * @param {{dropped?:number, quiet?:boolean}} [opts]
   */
  function sendRelays(main, relays, { dropped = 0, quiet = false } = {}) {
    if (!dsh.createUserMessage) throw new Error('@deepseek-ai/dsh-llm is not available')
    const lang = language()
    const text = renderRelayMessage({ relays, dropped, lang, tz })
    const message = dsh.createUserMessage({ content: [{ type: 'text', text }], source: { kind: MESSAGE_SOURCE_KIND, form: 'notice', summary: relaySummary(relays, lang) } })
    armMain(main)
    const capped = quiet || dailyStatus(store.getState().usage, cfg().budgetDaily, now(), tz).remaining <= 0
    if (capped) main.inject(message)
    else main.steer(message)
    return capped ? 'injected' : 'steered'
  }

  /**
   * Deliver one channel turn's result: to the valid main conversation at once
   * (not held back by the user-activity yield), otherwise into the persistent
   * queue that the next main conversation's configuration request carries.
   * @param {import('./core/types.js').TdRelay} r
   * @param {{guardStopped:boolean}} info
   */
  async function deliverRelay(r, info) {
    // Kept with the relay: a guard-stopped turn is delivered without waking, even later from the queue.
    const relayRec = info.guardStopped ? { ...r, quiet: true } : r
    try {
      const st = /** @type {any} */ (store.getState())
      // While the configuration request is owed but not yet running, reports wait for it; once its turn runs they go straight in.
      const kickoffOwed = Boolean(st.kickoffPending) && !kickoffTurnRunning
      if (stopped || !cfg().enabled || mainBinding().state !== 'ok' || kickoffOwed || (st.pendingRelays ?? []).length) {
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
      sendRelays(main, [r], { quiet: info.guardStopped })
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
    const text = `Script "${scriptId}" of this channel was stopped: ${error.replace(/^blocked by the command allowlist:\s*/, '')}\nIts findings are not collected until the command is allowed (td_cli_allow, only when it changes no outside state) or the script is changed (td_channel_upsert).`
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
      const main = await liveMain()
      /** @type {'none'|'steered'|'injected'} */
      let how = 'none'
      const batches = relayBatches(q)
      if (!batches.length) batches.push({ quiet: false, relays: [] })
      for (const [i, b] of batches.entries()) {
        const told = i === 0 ? dropped : 0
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
      return sid ? svc('agents')?.get(sid) : undefined
    }
    const sid = store.getChannel(target)?.sessionId
    return sid ? svc('agents')?.get(sid) : undefined
  }

  /** Last compaction outcome (diagnostics). @type {Map<string, {at:number, result:any}>} */
  const compactLog = new Map()

  /**
   * Compact the main conversation (channel conversations compact automatically).
   * @param {'main'|string} target
   */
  /** In-flight compaction of the main conversation (relays wait for it). @type {Promise<unknown>|null} */
  let mainCompaction = null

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
      const engine = svc('agentPresets')?.serviceFor?.(agent, 'compaction')
      if (!engine?.compactNow) return { ok: false, compacted: false, error: 'no compaction service for this agent' }
      const st = store.getState()
      if (st.mainLastCompactedAt !== null && (st.mainLastActivityAt === null || st.mainLastActivityAt <= st.mainLastCompactedAt)) return { ok: true, compacted: false }
      const tokens = contextTokens('main')
      if (tokens !== null && tokens < cfg().compactMinTokens) return { ok: true, compacted: false }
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
    const agent = b.sessionId && b.state === 'ok' ? svc('agents')?.get(b.sessionId) : undefined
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
    const agent = ch?.sessionId ? svc('agents')?.get(ch.sessionId) : undefined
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
    if (importErrors.length) out.push({ code: 'preset-failed', message: `DSH modules unavailable: ${importErrors.join('; ')}` })
    const c = cfg()
    for (const [label, ref] of /** @type {[string, any][]} */ ([['main', c.mainModel], ['channel', c.channelModel]])) {
      if (ref && models.loaded() && !models.isAvailable(ref)) out.push({ code: 'model-unavailable', message: `The ${label} model ${ref.provider}/${ref.model} is not available.` })
    }
    return out
  }

  /** Facts for computeConfigState (routes /status and /items). */
  function facts() {
    const pe = presets.error() ?? (importErrors.length ? `DSH modules unavailable: ${importErrors.join('; ')}` : null)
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
    /** @param {string} spec */
    const load = async (spec) => {
      try {
        return await import(spec)
      } catch (err) {
        importErrors.push(`${spec}: ${msg(err)}`)
        return null
      }
    }
    const tools = await load('@deepseek-ai/dsh-tools')
    const pipeline = await load('@deepseek-ai/dsh-tools/pipeline')
    const llm = await load('@deepseek-ai/dsh-llm')
    const approval = await load('@deepseek-ai/dsh-user-approval')
    const sandbox = await load('@deepseek-ai/dsh-sandbox-policy')
    dsh.defineTool = tools?.defineTool
    dsh.AgentToolRegistry = pipeline?.AgentToolRegistry
    dsh.createUserMessage = llm?.createUserMessage
    dsh.extractTextContent = llm?.extractTextContent
    dsh.setApprovalPolicy = approval?.setApprovalPolicy
    dsh.setSandboxMode = sandbox?.setSandboxMode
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
    await presets.sync(cfg().channelModel)
    const auditTimer = setTimeout(() => { presets.audit().catch(() => {}) }, 5_000)
    auditTimer.unref?.()
    disposers.push(() => clearTimeout(auditTimer))
    models.refresh()
    for (const c of store.listChannels()) channelModelSeen.set(c.id, c.model ? `${c.model.provider}/${c.model.model}` : '')

    disposers.push(config.subscribe((c, changed) => {
      guard(() => {
        if (changed.includes('channelModel')) {
          void presets.sync(c.channelModel).then(() => {
            const t = setTimeout(() => { presets.audit().catch(() => {}) }, 5_000)
            t.unref?.()
          })
          for (const ch of store.listChannels()) if (!ch.model) syncChannelModel(ch.id)
        }
        if (changed.includes('mainModel')) void syncMainModel()
        if (changed.includes('channelModel') || changed.includes('mainModel')) models.refresh()
        if (changed.includes('outputLanguage')) localeCache = null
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
    guard(() => {
      if (!dsh.AgentToolRegistry || !dsh.defineTool) return
      const toolsSvc = svc('tools')
      if (!toolsSvc) return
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
          const toolsSvc = svc('tools')
          if (!toolsSvc) return null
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
          if (agent) {
            try {
              add(toolsSvc.getAll(agent))
            } catch {
              /* ignore */
            }
          }
          if (!byName.size) return agent ? [] : null
          // The main preset's own tools (td_*, schedule_*) are not available to channels.
          return [...byName.values()].filter((t) => !MAIN_ONLY_TOOL_RE.test(t.name))
        },
        language: () => language(),
        channelSessionState: (id) => channelSessionState(store.getChannel(id)),
        askChannel: (id, q, signal) => askChannel(id, q, signal),
        deleteChannel: (id, opts) => deleteChannel(id, opts),
        moveScripts: (args) => moveScripts(args),
        listWorkspaces: async () => (deps.listWorkspaces ? await deps.listWorkspaces() : []),
        conversation,
      })
      for (const spec of specs) disposers.push(registry.register(toDshTool(spec)))
      disposers.push(toolsSvc.include(registry))
      mainRegistry = registry
    })

    guard(() => {
      const offCreated = ctx.on('agent/created', (/** @type {any} */ payload) => {
        guard(() => {
          const agent = payload?.agent
          armMain(agent)
          armChannel(agent)
          void armDescendant(agent)
          const h = agent?.session?.header
          if (h?.parentSession) tracker.attach(agent.id, { parentSession: h.parentSession, origin: h.origin ?? null, createdAt: h.createdAt ?? null })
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
          if (blockedChannelStep(payload)) {
            onBlockedChannelStep(payload)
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
      for (const off of [offCreated, offDisposed, offPreStep, offEvent, offArchived, offUnarchiving, offDomain]) if (typeof off === 'function') disposers.push(off)
    })
    guard(() => {
      for (const a of svc('agents')?.list?.() ?? []) {
        armMain(a)
        armChannel(a)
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
          const key = ch?.model ? `${ch.model.provider}/${ch.model.model}` : ''
          if (ch && !ch.deleted && channelModelSeen.has(id) && channelModelSeen.get(id) !== key) syncChannelModel(id)
          if (ch) channelModelSeen.set(id, key)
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
    // Restore a switched approval now rather than in the deferred end hook.
    try {
      const pending = /** @type {any} */ (store.getState()).approvalRestore
      const live = pending ? svc('agents')?.get(pending.sessionId) : undefined
      if (live) await restorePendingApproval(live)
    } catch (err) {
      logger.warn?.(`[task-discovery] restoring the approval policy on stop failed: ${msg(err)}`)
    }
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
    settleApprovalForTest: (/** @type {string} */ sid) => settleApprovalFor(sid),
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
    /** Debug: how a disabled channel's stopped step is made visible. @param {'none'|'inject'} mode */
    setDisabledNotice: (/** @type {'none'|'inject'} */ mode) => { disabledNotice = mode === 'inject' ? 'inject' : 'none' },
    wakeChannel,
    deliverToMain,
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
      const agent = svc('agents')?.get(sessionId)
      const toolsSvc = svc('tools')
      return agent && toolsSvc ? toolsSvc.getAll(agent).map((/** @type {any} */ t) => t.name) : null
    },
    /** Current approval policy of a live session (diagnostics). @param {string} sessionId */
    approvalOf(sessionId) {
      const agent = svc('agents')?.get(sessionId)
      return agent ? { effective: approvalOf(agent.session), override: svc('approval')?.overrideOf?.(agent.session) ?? null } : null
    },
    language,
    compactLog: () => Object.fromEntries(compactLog),
    /** Registry rows of our presets, with activation diagnostics (diagnostics). */
    async presetRows() {
      const list = await svc('agentPresets')?.list?.()
      return (list ?? []).filter((/** @type {any} */ p) => p.id === MAIN_PRESET_ID || p.id === CHANNEL_PRESET_ID)
    },
  }
}
