// One-minute heartbeat (PLAN section 5, CONTRACT section 7). Every due-time
// decision comes from host/core; this file only sequences work, applies
// results to the store and isolates failures. Nothing thrown here escapes a
// timer callback: the host process also runs the user's other sessions.

import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { computeConfigState, isOperational } from './core/config-schema.js'
import { isScriptRoundDue, nextScriptRoundAt, selectChannelsToWake, deliveryDecision, discoveryDecision, compactionDecision, clampFutureTimestamps, FAIL_STREAK_ALERT } from './core/due.js'
import { canStartWake, remainingToday, systemTzOffset } from './core/budget.js'
import { buildStdin, evaluateRun, foldRunResult, applyRoundOutcome, mergeAnchorStates, mergePending, MAX_OUTPUT_BYTES } from './core/script-io.js'
import { activeAnchors, applyAnchorStates } from './core/events.js'
import { buildMainWakeContext } from './core/wake.js'
import { CONVERSATION_CHANNEL_ID } from './core/channels.js'
import { buildScriptEnv } from './probe.js'
import { activeRules } from './core/cli-allow.js'
import { guardEnv, prepareGuardDir } from './script-guard.js'
import { refusedRunnerReason, scriptRunner } from './core/script-check.js'
import { PENDING_ITEMS_MAX } from './prompts.js'
import { CHANNEL_LIMITS } from './core/channels.js'

/** @typedef {import('./core/types.js').TdChannel} TdChannel */
/** @typedef {import('./core/types.js').TdScript} TdScript */
/** @typedef {import('./core/types.js').TdConfig} TdConfig */
/** @typedef {import('./core/types.js').TdPendingItem} TdPendingItem */
/** @typedef {import('./store.js').Store} Store */

export const HEARTBEAT_MS = 60_000
/** Back-off after a failed (not busy) main delivery / discovery, in-memory only. */
export const DELIVERY_RETRY_MS = 15 * 60_000
export const DISCOVERY_RETRY_MS = 60 * 60_000
export const STDOUT_PREVIEW_CHARS = 4000

/**
 * Concurrency limiter: `run(fn)` starts fn when fewer than `limit` are running.
 * @param {number} limit
 */
export function createLimiter(limit) {
  let active = 0
  /** @type {(()=>void)[]} */
  const waiting = []
  const next = () => {
    if (active >= Math.max(1, limit) || !waiting.length) return
    active++
    const start = /** @type {()=>void} */ (waiting.shift())
    start()
  }
  return {
    /** @template R @param {()=>Promise<R>} fn @returns {Promise<R>} */
    run(fn) {
      return new Promise((resolve, reject) => {
        waiting.push(() => {
          Promise.resolve().then(fn).then(resolve, reject).finally(() => {
            active--
            next()
          })
        })
        next()
      })
    },
  }
}

/**
 * Run `fn` over items with at most `limit` in flight. Never rejects; each
 * result is {ok, value} or {ok:false, error}.
 * @template T, R
 * @param {T[]} items
 * @param {number} limit
 * @param {(item:T, index:number)=>Promise<R>} fn
 * @returns {Promise<({ok:true, value:R}|{ok:false, error:unknown})[]>}
 */
export async function runPool(items, limit, fn) {
  /** @type {({ok:true, value:R}|{ok:false, error:unknown})[]} */
  const results = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      try {
        results[i] = { ok: true, value: await fn(items[i], i) }
      } catch (error) {
        results[i] = { ok: false, error }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker))
  return results
}

/** Identity key of a pending item / report / feedback for "remove what was delivered". @param {unknown} x */
const keyOf = (x) => JSON.stringify(x)

/**
 * Remove delivered entries (by value identity) while keeping entries that
 * arrived during the wake.
 * @template T
 * @param {T[]} queue
 * @param {T[]} delivered
 * @returns {T[]}
 */
export function removeDelivered(queue, delivered) {
  const counts = new Map()
  for (const d of delivered) counts.set(keyOf(d), (counts.get(keyOf(d)) ?? 0) + 1)
  return queue.filter((q) => {
    const k = keyOf(q)
    const n = counts.get(k) ?? 0
    if (n > 0) {
      counts.set(k, n - 1)
      return false
    }
    return true
  })
}

/** @param {string} text */
const hashKey = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16)

/** @param {number} ms @param {AbortSignal} [signal] */
function defaultSleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve(undefined)
    const t = setTimeout(done, ms)
    function done() {
      signal?.removeEventListener('abort', done)
      clearTimeout(t)
      resolve(undefined)
    }
    signal?.addEventListener('abort', done, { once: true })
  })
}

/**
 * @typedef {object} SchedulerDeps
 * @property {Store} store
 * @property {{get:()=>TdConfig}} config
 * @property {import('./agents.js').AgentRuntime|any} agents
 * @property {{available:()=>Promise<boolean>, run:(spec:any)=>Promise<any>}} runScript  host/probe.js runner
 * @property {any} [conversation]     host/conversation.js source (detect, anchorStates, lastChangedWorkspaceIds, workspaceActivity, workspaceTitles)
 * @property {{info?:Function, warn?:Function, error?:Function}} [logger]
 * @property {()=>number} [now]
 * @property {(fn:()=>void, ms:number)=>any} [setInterval]
 * @property {(h:any)=>void} [clearInterval]
 * @property {(ms:number, signal?:AbortSignal)=>Promise<unknown>} [sleep]  jitter sleep
 * @property {()=>number} [random]
 * @property {import('./core/budget.js').TzOffset} [tz]
 * @property {string} [dataDir]      plugin data dir; scripts live in <dataDir>/workspace/channels/<id>
 * @property {(channelId:string)=>{channelDir:string, stateDir:string}} [channelDirs]
 * @property {(dir:string)=>Promise<unknown>} [ensureDir]
 * @property {Record<string,string|undefined>} [hostEnv]
 * @property {number} [heartbeatMs]
 */

/**
 * @param {SchedulerDeps} deps
 */
export function createScheduler(deps) {
  const {
    store, config, agents, runScript, conversation, logger,
    now = Date.now,
    sleep = defaultSleep,
    random = Math.random,
    tz = systemTzOffset,
    hostEnv = process.env,
    heartbeatMs = HEARTBEAT_MS,
    ensureDir = (dir) => mkdir(dir, { recursive: true }),
  } = deps
  const setIv = deps.setInterval ?? ((fn, ms) => setInterval(fn, ms))
  const clearIv = deps.clearInterval ?? ((h) => clearInterval(h))
  /**
   * Runtime guard of channel scripts: the allowlist and the PATH shims are
   * written before each run; the environment makes Node, Python and shimmed
   * tools judge every command and refuse write requests. null (tests without a
   * data directory): no guard.
   * @returns {Record<string,string>}
   */
  const scriptGuardEnv = deps.scriptGuardEnv ?? (() => {
    if (!deps.dataDir) return {}
    const guardDir = join(deps.dataDir, 'workspace', '.td-guard')
    prepareGuardDir(guardDir, activeRules(/** @type {any} */ (store.getState())))
    return guardEnv({ guardDir, nodePath: process.execPath, hostPath: hostEnv.PATH ?? '' })
  })
  const channelDirs = deps.channelDirs ?? ((id) => {
    const channelDir = join(deps.dataDir ?? '.', 'workspace', 'channels', id)
    return { channelDir, stateDir: join(channelDir, 'state') }
  })

  let started = false
  let stopped = false
  /** @type {any} */
  let timer = null
  let ticking = false
  const lifetime = new AbortController()
  /** @type {Promise<unknown>|null} */ let roundJob = null
  /** @type {Promise<unknown>|null} */ let mainJob = null
  /** @type {Promise<unknown>|null} */ let compactJob = null
  /** @type {Set<Promise<unknown>>} */ const extraJobs = new Set()
  /** Per-channel serialization of script runs. @type {Map<string, Promise<unknown>>} */
  const channelLocks = new Map()
  /** Channels whose last wake failed; a clean script round does not reset their failStreak. @type {Set<string>} */
  const wakeFailing = new Set()
  let deliveryRetryAt = 0
  let discoveryRetryAt = 0

  const log = (/** @type {'info'|'warn'|'error'} */ level, /** @type {string} */ msg, /** @type {unknown} */ err) => {
    try {
      const text = err === undefined ? msg : `${msg}: ${/** @type {any} */ (err)?.stack ?? /** @type {any} */ (err)?.message ?? err}`
      ;(logger?.[level] ?? logger?.warn)?.call(logger, `[task-discovery] ${text}`)
    } catch {
      /* logging must never throw */
    }
  }

  /** Track a background job and swallow its errors. @param {Promise<unknown>} p @param {string} label */
  const track = (p, label) => {
    const guarded = p.catch((err) => log('error', `${label} failed`, err))
    extraJobs.add(guarded)
    guarded.finally(() => extraJobs.delete(guarded))
    return guarded
  }

  function pluginState() {
    const problems = (() => {
      try {
        return agents?.problems?.() ?? []
      } catch {
        return []
      }
    })()
    let mainState = null
    try {
      mainState = agents?.mainBinding?.()?.state ?? null
    } catch {
      mainState = null
    }
    return computeConfigState(config.get(), {
      mainState,
      storeFailed: Boolean(store.failure),
      presetFailed: problems.some((/** @type {any} */ p) => p.code === 'preset-failed'),
      modelAvailable: agents?.isModelAvailable ? (ref) => {
        try {
          return agents.isModelAvailable(ref)
        } catch {
          return true
        }
      } : null,
    }).state
  }

  /**
   * Revision 4: nothing runs while the plugin is not ok — in particular while
   * the main conversation is missing (frozen): no script rounds, no wakes, no
   * configuration request. Items stay visible (routes).
   */
  const operational = () => isOperational(pluginState())

  /** @param {boolean} manual */
  function wakeAllowed(manual) {
    const s = store.getState()
    return canStartWake({ usage: s.usage, config: config.get(), now: now(), tz, manual }).allowed
  }

  const remaining = () => remainingToday(store.getState().usage, config.get().budgetDaily, now(), tz)

  /** Serialize work per channel. @template T @param {string} id @param {()=>Promise<T>} fn @returns {Promise<T>} */
  function withChannelLock(id, fn) {
    const prev = channelLocks.get(id) ?? Promise.resolve()
    const run = prev.then(fn, fn)
    const tail = run.catch(() => {})
    channelLocks.set(id, tail)
    tail.then(() => {
      if (channelLocks.get(id) === tail) channelLocks.delete(id)
    })
    return run
  }

  // -------------------------------------------------------------------------
  // Scripts

  /**
   * Run every script of one channel (serially) and record the results.
   * @param {string} channelId
   * @param {{signal:AbortSignal, jitter:boolean, sandboxOk:boolean}} opts
   */
  function runChannelScriptsInternal(channelId, { signal, jitter, sandboxOk }) {
    return withChannelLock(channelId, async () => {
      const ch = store.getChannel(channelId)
      if (!ch || ch.deleted) return []
      const { channelDir, stateDir } = channelDirs(channelId)
      /** @type {{scriptId:string, at:number, evaluation:any, ok:boolean, error:string|null, itemCount:number, durationMs:number, stdoutPreview:string, stderrTail:string}[]} */
      const results = []
      for (const script of ch.scripts) {
        if (signal.aborted) break
        if (jitter) await sleep(100 + Math.floor(random() * 700), signal)
        if (signal.aborted) break
        const t = now()
        if (!sandboxOk) {
          const evaluation = evaluateRun({ script, outcome: { exitCode: null, spawnError: 'sandbox unavailable', stdout: '' }, now: t })
          results.push({ scriptId: script.id, at: t, evaluation, ok: false, error: evaluation.error, itemCount: 0, durationMs: 0, stdoutPreview: '', stderrTail: '' })
          continue
        }
        const anchors = activeAnchors(store.listEvents(), channelId)
        let out
        if (scriptRunner(script.argv) === 'refused') {
          // Written before this rule: not run; the run fails with the reason and the main conversation is told once.
          out = { ok: false, exitCode: 97, signal: null, stdout: '', stderr: `TD-BLOCKED: ${refusedRunnerReason(script.argv)}`, truncated: false, timedOut: false, aborted: false, durationMs: 0 }
        } else try {
          await ensureDir(stateDir)
          out = await runScript.run({
            argv: script.argv,
            stdin: buildStdin({ progress: script.progress, anchors, now: t }),
            cwd: channelDir,
            writableRoots: [stateDir, ...ch.writablePaths],
            env: buildScriptEnv({ passEnv: ch.passEnv, hostEnv, extra: { TD_CHANNEL_ID: channelId, TD_STATE_DIR: stateDir, ...scriptGuardEnv() } }),
            timeoutMs: Math.min(script.timeoutSec, CHANNEL_LIMITS.maxTimeoutSec) * 1000,
            maxBytes: MAX_OUTPUT_BYTES,
            signal,
          })
        } catch (err) {
          out = { ok: false, exitCode: null, stdout: '', stderr: '', truncated: false, timedOut: false, aborted: signal.aborted, durationMs: now() - t, error: String(/** @type {any} */ (err)?.message ?? err) }
        }
        if (out.aborted) break // stop(): do not record a half run
        const evaluation = evaluateRun({
          script,
          outcome: { exitCode: out.exitCode, signal: out.signal, timedOut: out.timedOut, outputOverflow: out.truncated, spawnError: out.error ?? null, stdout: out.stdout ?? '', stderr: out.stderr ?? '' },
          now: t,
        })
        results.push({
          scriptId: script.id,
          at: t,
          evaluation,
          ok: evaluation.ok,
          error: evaluation.error,
          itemCount: evaluation.pending.length,
          durationMs: out.durationMs ?? now() - t,
          stdoutPreview: String(out.stdout ?? '').slice(0, STDOUT_PREVIEW_CHARS),
          stderrTail: String(out.stderr ?? '').slice(-2000),
        })
      }
      if (results.length) await recordScriptResults(channelId, results)
      if (results.length) await noticeBlockedScripts(channelId, results)
      return results
    })
  }

  /**
   * Tell the main conversation once when a script is stopped by the command
   * allowlist; again only after the script's definition, the refused command
   * or the rules change.
   * @param {string} channelId
   * @param {{scriptId:string, ok:boolean, error:string|null}[]} results
   */
  async function noticeBlockedScripts(channelId, results) {
    const ch = store.getChannel(channelId)
    if (!ch) return
    const st = /** @type {any} */ (store.getState())
    const seen = st.blockedNotices && typeof st.blockedNotices === 'object' ? st.blockedNotices : {}
    const rulesKey = activeRules(st).map((r) => r.pattern).join('\n')
    /** @type {Record<string,string|null>} */
    const updates = {}
    /** @type {{scriptId:string, error:string}[]} */
    const toSend = []
    for (const r of results) {
      const id = `${channelId}/${r.scriptId}`
      const blocked = !r.ok && typeof r.error === 'string' && r.error.startsWith('blocked by the command allowlist:')
      if (!blocked) {
        if (seen[id]) updates[id] = null
        continue
      }
      const sc = ch.scripts.find((x) => x.id === r.scriptId)
      const key = hashKey(`${JSON.stringify(sc ? [sc.argv, sc.mode, sc.timeoutSec] : null)}\n${r.error}\n${rulesKey}`)
      if (seen[id] === key) continue
      updates[id] = key
      toSend.push({ scriptId: r.scriptId, error: /** @type {string} */ (r.error) })
    }
    if (!Object.keys(updates).length) return
    await store.transact((tx) => {
      const s = /** @type {any} */ (tx.state)
      const next = { ...(s.blockedNotices ?? {}) }
      for (const [k, v] of Object.entries(updates)) {
        if (v === null) delete next[k]
        else next[k] = v
      }
      s.blockedNotices = next
    }, { silent: true })
    for (const b of toSend) {
      try {
        await agents.notifyScriptBlocked?.({ channelId, scriptId: b.scriptId, error: b.error })
      } catch (err) {
        logger?.warn?.(`[task-discovery] could not tell the main conversation about a blocked script: ${/** @type {any} */ (err)?.message ?? err}`)
      }
    }
  }

  /**
   * One transaction: fold script results, failStreak, anchor bookkeeping.
   * @param {string} channelId
   * @param {{scriptId:string, at:number, evaluation:any}[]} results
   */
  async function recordScriptResults(channelId, results) {
    await store.transact((tx) => {
      const ch = tx.getChannel(channelId)
      if (!ch || ch.deleted) return
      let next = ch
      for (const r of results) next = foldRunResult(next, r.scriptId, r.evaluation, r.at)
      const anyFailed = results.some((r) => !r.evaluation.ok)
      if (anyFailed || !wakeFailing.has(channelId)) next = applyRoundOutcome(next, { anyFailed })
      tx.putChannel(next)
      const anchors = mergeAnchorStates(results.filter((r) => r.evaluation.ok).map((r) => r.evaluation.anchors))
      if (Object.keys(anchors).length) {
        const res = applyAnchorStates({ events: tx.events(), channelId, anchors, lists: tx.state.lists, now: tx.now })
        for (const e of res.events) tx.putEvent(e)
        tx.state.lists = res.lists
      }
    })
  }

  /** Built-in conversation channel: zero-model probe + archived-session anchors. */
  async function probeConversation() {
    const ch = store.getChannel(CONVERSATION_CHANNEL_ID)
    if (!conversation || !ch || ch.deleted || !ch.enabled) return 0
    return withChannelLock(CONVERSATION_CHANNEL_ID, async () => {
      const items = /** @type {TdPendingItem[]} */ (await conversation.detect())
      const anchors = activeAnchors(store.listEvents(), CONVERSATION_CHANNEL_ID)
      const states = anchors.length && conversation.anchorStates ? await conversation.anchorStates(anchors) : {}
      await store.transact((tx) => {
        const c = tx.getChannel(CONVERSATION_CHANNEL_ID)
        if (!c) return
        if (items.length) tx.putChannel({ ...c, pending: mergePending(c.pending, items) })
        if (Object.keys(states).length) {
          const res = applyAnchorStates({ events: tx.events(), channelId: CONVERSATION_CHANNEL_ID, anchors: states, lists: tx.state.lists, now: tx.now })
          for (const e of res.events) tx.putEvent(e)
          tx.state.lists = res.lists
        }
      })
      return items.length
    })
  }

  // -------------------------------------------------------------------------
  // Channel wakes

  /**
   * The check before waking the main conversation (feedback, discovery):
   * load it (no model call), then compact when compactionDecision says so.
   * Checked before every such wake. A load failure only warns; the wake goes on.
   */
  async function compactMainBeforeWakeIfDue() {
    if (!agents.mainStatus().exists) return
    let agent
    try {
      agent = await agents.ensureMainLive()
    } catch (err) {
      log('warn', 'loading the main conversation before a wake failed', err)
      return
    }
    await agents.compactMainIfDue(agent)
  }


  /**
   * Whether channel conversations may be woken now: not while the main
   * conversation is missing (frozen) or its configuration request is still
   * owed. Concurrency (agentConcurrency), the budget and the runaway guard
   * apply as before.
   * @returns {string|null} reason to hold back, or null
   */
  function channelWakeHold({ duringKickoff = false } = {}) {
    const m = agents.mainStatus()
    if (m.ok === false) return 'main-missing'
    // The configuration request after creating the main conversation goes first
    // (unless that configuration turn itself asks for the wake).
    if (!duringKickoff && /** @type {any} */ (store.getState()).kickoffPending) return 'busy'
    // A busy main conversation or a user active there no longer holds channels
    // back: their reports are steered in at the next step (revision 4).
    return null
  }

  /**
   * @param {string} channelId
   * @param {'pending'|'self-check'|'no-script'} reason
   * @param {{signal:AbortSignal, manual:boolean, duringKickoff?:boolean}} opts
   */
  async function wakeChannel(channelId, reason, { signal, manual, duringKickoff = false }) {
    if (signal.aborted || !wakeAllowed(manual)) return { skipped: 'budget' }
    const ch = store.getChannel(channelId)
    if (!ch || ch.deleted || !ch.enabled) return { skipped: 'gone' }
    const hold = channelWakeHold({ duringKickoff })
    if (hold) return hold === 'busy' ? { busy: true } : { skipped: hold }
    activeWakes++
    try {
      return await doWakeChannel(channelId, reason, ch, { signal })
    } finally {
      activeWakes--
    }
  }

  /** Channel wakes in progress (rounds, manual and trial wakes alike). */
  let activeWakes = 0

  /**
   * @param {string} channelId
   * @param {'pending'|'self-check'|'no-script'} reason
   * @param {import('./core/types.js').TdChannel} ch
   * @param {{signal:AbortSignal}} opts
   */
  async function doWakeChannel(channelId, reason, ch, { signal }) {
    // One wake carries at most PENDING_ITEMS_MAX items (all of them are shown);
    // the rest stay for the next wake.
    const pending = ch.pending.slice(0, PENDING_ITEMS_MAX)
    const events = store.listEvents()
    const anchors = events
      .filter((e) => e.status === 'active' && e.channelId === channelId && e.anchor)
      .map((e) => ({ externalId: /** @type {any} */ (e.anchor).externalId, url: /** @type {any} */ (e.anchor).url, title: e.title }))
    let res
    try {
      res = await agents.wakeChannel(channelId, { reason: reason === 'self-check' ? 'quiet' : reason, pending, anchors, remainingBudget: remaining(), signal })
    } catch (err) {
      res = { ok: false, stopped: 'error', error: String(/** @type {any} */ (err)?.message ?? err) }
    }
    const t = now()
    if (res?.stopped === 'busy') return { busy: true }
    await store.transact((tx) => {
      const c = tx.getChannel(channelId)
      if (!c) return
      if (res?.ok) tx.putChannel({ ...c, pending: removeDelivered(c.pending, pending), lastWakeAt: t, lastActivityAt: t, failStreak: 0 })
      else tx.putChannel({ ...c, failStreak: c.failStreak + 1 })
    })
    if (res?.ok) wakeFailing.delete(channelId)
    else wakeFailing.add(channelId)
    if (!res?.ok) log('warn', `channel ${channelId} wake failed (${res?.stopped ?? 'error'}${res?.error ? `: ${res.error}` : ''})`)
    return res
  }

  // -------------------------------------------------------------------------
  // Rounds

  /** @param {{manual:boolean}} opts */
  async function runRound({ manual }) {
    const ac = new AbortController()
    const signal = AbortSignal.any([lifetime.signal, ac.signal])
    const cfg = config.get()
    await store.transact((tx) => {
      tx.state.lastScriptRoundAt = tx.now
    }, { silent: true })
    const channels = store.listChannels().filter((c) => c.enabled && !c.deleted)
    const withScripts = channels.filter((c) => c.scripts.length > 0)
    let sandboxOk = false
    if (withScripts.length) {
      try {
        sandboxOk = await runScript.available()
      } catch (err) {
        log('warn', 'sandbox availability check failed', err)
      }
    }
    // Each channel enters its wake as soon as its own scripts are done: one
    // slow script never holds back the wakes of other channels.
    const wakeLimiter = createLimiter(config.get().agentConcurrency)
    /** @type {Promise<unknown>[]} */
    const wakeJobs = []
    const queueWake = (/** @type {string} */ channelId) => {
      if (signal.aborted || !operational()) return
      const ch = store.getChannel(channelId)
      if (!ch) return
      const [w] = selectChannelsToWake({ channels: [ch], config: config.get(), now: now(), wakeAllowed: wakeAllowed(manual) })
      if (!w) return
      wakeJobs.push(wakeLimiter.run(() => wakeChannel(w.channelId, w.reason, { signal, manual })).catch((err) => log('warn', `channel ${channelId} wake job failed`, err)))
    }
    for (const c of channels) if (c.scripts.length === 0 && c.builtin !== 'conversation') queueWake(c.id)
    const scriptJobs = runPool(withScripts, cfg.scriptConcurrency, async (c) => {
      try {
        return await runChannelScriptsInternal(c.id, { signal, jitter: true, sandboxOk })
      } finally {
        queueWake(c.id)
      }
    })
    const convJob = probeConversation()
      .catch((err) => log('warn', 'conversation probe failed', err))
      .finally(() => queueWake(CONVERSATION_CHANNEL_ID))
    const scriptResults = await scriptJobs
    for (const r of scriptResults) if (!r.ok) log('warn', 'channel script job failed', r.error)
    await convJob
    await Promise.allSettled(wakeJobs)
  }

  /** A round was asked for while one was running: run one more right after it. */
  let roundAgain = false

  /** @param {{manual:boolean}} opts */
  function startRound(opts) {
    if (roundJob) return roundJob
    roundJob = runRound(opts)
      .catch((err) => log('error', 'script round failed', err))
      .finally(() => {
        roundJob = null
        if (roundAgain && !stopped) {
          roundAgain = false
          if (operational()) track(startRound({ manual: false }), 'follow-up script round')
        }
      })
    return roundJob
  }

  /**
   * Run a script round as soon as possible (now, or right after the one in
   * progress): the channels the configuration turn just set up are woken with
   * what their trial runs found, instead of at the next scheduled round.
   */
  function roundSoon() {
    if (stopped || !operational()) return
    if (roundJob) roundAgain = true
    else track(startRound({ manual: false }), 'script round after configuration')
  }

  // -------------------------------------------------------------------------
  // Main agent: delivery and discovery

  async function mainBlocked() {
    const st = agents.mainStatus()
    return { busy: st.exists && st.live && !st.idle, lastUserMessageAt: st.lastUserMessageAt ?? null }
  }

  async function buildWakeContext({ reports, feedback, trigger, involved }) {
    const titles = conversation?.workspaceTitles?.() ?? []
    /** @type {Record<string, number|null>} */
    let activity = {}
    try {
      activity = (await conversation?.workspaceActivity?.()) ?? {}
    } catch (err) {
      log('warn', 'workspace activity failed', err)
    }
    const titleOf = new Map(titles.map((/** @type {any} */ w) => [w.id, w.title]))
    const ids = new Set([...Object.keys(store.getState().lists.workspaces), ...titleOf.keys()])
    return buildMainWakeContext({
      state: store.getState(),
      eventsById: store.eventsMap(),
      channels: store.listChannels(),
      dshWorkspaces: [...ids].map((id) => ({ id, title: titleOf.get(id) ?? id, lastUserMessageAt: activity[id] ?? null })),
      config: config.get(),
      now: now(),
      tz,
      involvedWorkspaceIds: involved,
      trigger,
      reports,
      feedback,
    })
  }

  const failingChannelList = () =>
    store.listChannels().filter((c) => !c.deleted && c.failStreak >= FAIL_STREAK_ALERT).map((c) => ({ id: c.id, name: c.name, failStreak: c.failStreak }))

  async function maybeDeliver() {
    const t = now()
    if (t < deliveryRetryAt) return false
    const s = store.getState()
    const cfg = config.get()
    const main = await mainBlocked()
    const d = deliveryDecision({
      reportCount: 0,
      feedbackCount: s.feedbackQueue.length,
      mainLastWakeAt: s.mainLastWakeAt,
      feedbackWakeHours: cfg.feedbackWakeHours,
      mainBusy: main.busy,
      mainLastUserMessageAt: main.lastUserMessageAt,
      userActiveWindowMin: cfg.userActiveWindowMin,
      now: t,
      wakeAllowed: wakeAllowed(false),
    })
    if (!d.deliver) return false
    const reports = /** @type {any[]} */ ([])
    const feedback = [...s.feedbackQueue]
    const wakeContext = await buildWakeContext({ reports, feedback, trigger: d.trigger, involved: [] })
    try {
      await compactMainBeforeWakeIfDue()
    } catch (err) {
      log('warn', 'pre-wake compaction of main failed', err)
    }
    let res
    try {
      res = await agents.deliverToMain({
        source: 'feedback',
        reports,
        feedback,
        wakeContext,
        failingChannels: failingChannelList(),
        remainingBudget: remaining(),
        firstDiscovery: false,
        signal: lifetime.signal,
      })
    } catch (err) {
      res = { ok: false, stopped: 'error', error: String(/** @type {any} */ (err)?.message ?? err) }
    }
    if (res?.ok) {
      const at = now()
      await store.transact((tx) => {
        tx.state.feedbackQueue = removeDelivered(tx.state.feedbackQueue, feedback)
        tx.state.mainLastWakeAt = at
        tx.state.mainLastActivityAt = at
      })
    } else if (res?.stopped !== 'busy') {
      deliveryRetryAt = now() + DELIVERY_RETRY_MS
      log('warn', `delivery to main failed (${res?.stopped ?? 'error'}${res?.error ? `: ${res.error}` : ''})`)
    }
    return true
  }

  async function maybeDiscover() {
    const t = now()
    if (t < discoveryRetryAt) return false
    const s = store.getState()
    const cfg = config.get()
    const d = discoveryDecision({ operational: true, firstDiscoveryDone: s.firstDiscoveryDone, lastDiscoveryAt: s.lastDiscoveryAt, discoveryIntervalDays: cfg.discoveryIntervalDays, now: t })
    if (!d.due || !wakeAllowed(false)) return false
    const main = await mainBlocked()
    if (main.busy) return false
    if (main.lastUserMessageAt !== null && t - main.lastUserMessageAt < cfg.userActiveWindowMin * 60_000) return false
    const wakeContext = await buildWakeContext({ reports: [], feedback: [], trigger: 'discovery', involved: [] })
    try {
      await compactMainBeforeWakeIfDue()
    } catch (err) {
      log('warn', 'pre-wake compaction of main failed', err)
    }
    let res
    try {
      res = await agents.deliverToMain({
        source: 'discovery',
        reports: [],
        feedback: [],
        wakeContext,
        failingChannels: failingChannelList(),
        remainingBudget: remaining(),
        firstDiscovery: d.reason === 'first',
        signal: lifetime.signal,
      })
    } catch (err) {
      res = { ok: false, stopped: 'error', error: String(/** @type {any} */ (err)?.message ?? err) }
    }
    if (res?.ok) {
      const at = now()
      await store.transact((tx) => {
        tx.state.firstDiscoveryDone = true
        tx.state.lastDiscoveryAt = at
        tx.state.mainLastWakeAt = at
        tx.state.mainLastActivityAt = at
      })
    } else if (res?.stopped !== 'busy') {
      discoveryRetryAt = now() + DISCOVERY_RETRY_MS
      log('warn', `discovery wake failed (${res?.stopped ?? 'error'}${res?.error ? `: ${res.error}` : ''})`)
    }
    return true
  }

  /**
   * Deliver the configuration request that follows the creation of a main
   * conversation (state.kickoffPending, persisted). Started by the user's
   * click: not held back by the daily cap or the user-activity yield; the
   * runaway guard applies. The flag is cleared once a turn ran (completed, or
   * stopped after spending calls, e.g. by the runaway guard: repeating it
   * would burn the same calls again); it stays when the message could not be
   * delivered (main busy, delivery error before any call) and is retried on
   * the next heartbeat.
   * @param {{onSent?:()=>void}} [opts]
   * @returns {Promise<{done:boolean, result:any}>}
   */
  async function runKickoff({ onSent } = {}) {
    const pending = /** @type {any} */ (store.getState()).kickoffPending
    if (!pending) return { done: true, result: null }
    const binding = agents.mainBinding?.()
    if (binding && (binding.state !== 'ok' || binding.sessionId !== pending.mainSessionId)) {
      // The conversation it was meant for is gone or replaced: drop it.
      await store.transact((tx) => { /** @type {any} */ (tx.state).kickoffPending = null }, { silent: true })
      return { done: true, result: null }
    }
    const wakeContext = await buildWakeContext({ reports: [], feedback: [], trigger: 'discovery', involved: [] })
    const mode = pending.mode === 'init' ? 'init' : 'existing'
    const st0 = /** @type {any} */ (store.getState())
    // Channel reports queued while there was no main conversation go with it.
    const relays = Array.isArray(st0.pendingRelays) ? [...st0.pendingRelays] : []
    const dropped = Number(st0.pendingRelaysDropped ?? 0)
    const channels = store.listChannels().filter((c) => !c.deleted).map((c) => ({ id: c.id, name: c.name, enabled: c.enabled, enabledBy: c.enabledBy ?? null, sessionState: agents.channelSessionState?.(c.id) ?? null }))
    let res
    try {
      res = await agents.deliverToMain({
        source: 'discovery',
        reports: [],
        feedback: [],
        wakeContext,
        failingChannels: failingChannelList(),
        remainingBudget: remaining(),
        firstDiscovery: !st0.firstDiscoveryDone,
        kickoff: { mode, channels, relays, dropped, afterFreeze: Boolean(pending.afterFreeze) },
        ignoreDailyCap: true,
        onSent,
        signal: lifetime.signal,
      })
    } catch (err) {
      res = { ok: false, stopped: 'error', calls: 0, error: String(/** @type {any} */ (err)?.message ?? err) }
    }
    const ran = Boolean(res?.ok) || (res?.stopped !== 'busy' && Number(res?.calls ?? 0) > 0)
    if (ran) {
      const at = now()
      await store.transact((tx) => {
        const st = /** @type {any} */ (tx.state)
        st.kickoffPending = null
        // The configuration ran (to the end, or until the guard stopped it).
        st.firstDiscoveryDone = true
        const told = new Set(relays.map((r) => r.id))
        st.pendingRelays = (Array.isArray(st.pendingRelays) ? st.pendingRelays : []).filter((/** @type {any} */ r) => !told.has(r.id))
        st.pendingRelaysDropped = Math.max(0, Number(st.pendingRelaysDropped ?? 0) - dropped)
        st.lastDiscoveryAt = at
        st.mainLastWakeAt = at
        st.mainLastActivityAt = at
      })
      if (!res?.ok) log('warn', `configuration turn stopped (${res?.stopped ?? 'error'}${res?.error ? `: ${res.error}` : ''}); not repeated`)
      // The channels it created (and their trial-run findings) are woken now, not at the next scheduled round.
      roundSoon()
    } else log('info', `configuration request not delivered yet (${res?.stopped ?? 'error'}${res?.error ? `: ${res.error}` : ''}); retried on the next heartbeat`)
    return { done: ran, result: res }
  }

  function startMainJob() {
    if (mainJob) return mainJob
    mainJob = (async () => {
      if (/** @type {any} */ (store.getState()).kickoffPending) {
        await runKickoff()
        return
      }
      if (await maybeDeliver()) return
      await maybeDiscover()
    })()
      .catch((err) => log('error', 'main agent job failed', err))
      .finally(() => {
        mainJob = null
      })
    return mainJob
  }

  // -------------------------------------------------------------------------
  // Idle compaction

  /** @param {'main'|string} target */
  async function doCompact(target) {
    const res = await agents.compact(target)
    // Only a real compaction moves lastCompactedAt; a skipped one (too small,
    // nothing new) must not hide later activity from the next check.
    if (!res?.ok || !res.compacted) return res
    const at = now()
    await store.transact((tx) => {
      if (target === 'main') tx.state.mainLastCompactedAt = at
    }, { silent: true })
    return res
  }

  /** Context size and window of a compaction target (null when not live or unknown). @param {{target:string, live:boolean}} x */
  const contextOf = (x) => {
    if (!x.live) return { contextTokens: null, contextWindow: null }
    if (typeof agents.contextInfo === 'function') {
      const i = agents.contextInfo(x.target)
      return { contextTokens: i.tokens, contextWindow: i.window }
    }
    return { contextTokens: agents.contextTokens(x.target), contextWindow: null }
  }

  async function compactIdle() {
    if (!wakeAllowed(false)) return
    const cfg = config.get()
    const s = store.getState()
    const t = now()
    /** @type {{target:string, live:boolean, idle:boolean, lastActivityAt:number|null, lastCompactedAt:number|null}[]} */
    const targets = []
    const m = agents.mainStatus()
    // Only the main conversation: channel conversations compact automatically
    // through their preset, at a low threshold.
    if (m.exists && m.ok !== false) targets.push({ target: 'main', live: m.live, idle: m.idle, lastActivityAt: s.mainLastActivityAt, lastCompactedAt: s.mainLastCompactedAt })
    for (const x of targets) {
      if (lifetime.signal.aborted) return
      const d = compactionDecision({
        inMemory: x.live, idle: x.idle, lastActivityAt: x.lastActivityAt, lastCompactedAt: x.lastCompactedAt,
        ...contextOf(x), idleCompactMin: cfg.idleCompactMin, compactMinTokens: cfg.compactMinTokens, compactMinPercent: cfg.compactMinPercent, now: t,
      })
      if (d.due && d.windowUnknown) log('info', `context window of ${x.target} unknown: compacting by the other conditions only`)
      if (!d.due) continue
      try {
        await doCompact(x.target)
      } catch (err) {
        log('warn', `compaction of ${x.target} failed`, err)
      }
    }
  }

  function startCompactJob() {
    if (compactJob) return compactJob
    compactJob = compactIdle()
      .catch((err) => log('error', 'compaction job failed', err))
      .finally(() => {
        compactJob = null
      })
    return compactJob
  }

  // -------------------------------------------------------------------------
  // Heartbeat

  /**
   * Why a manual start is refused, in the values the admin page knows:
   * main-missing, disabled, unconfigured, error.
   * @param {string} state plugin state
   */
  function refusalReason(state) {
    let mainState = null
    try {
      mainState = agents?.mainBinding?.()?.state ?? null
    } catch {
      mainState = null
    }
    if (state !== 'disabled' && mainState && mainState !== 'ok') return 'main-missing'
    return state === 'disabled' || state === 'unconfigured' ? state : 'error'
  }

  /** Clamp stored and in-memory times that lie in the future (clock moved back). */
  async function clampClock() {
    const t = now()
    if (deliveryRetryAt > t + DELIVERY_RETRY_MS) deliveryRetryAt = t
    if (discoveryRetryAt > t + DISCOVERY_RETRY_MS) discoveryRetryAt = t
    if (store.failure) return
    const { statePatch, channelPatches } = clampFutureTimestamps({ state: store.getState(), channels: store.listChannels(), now: t })
    if (!Object.keys(statePatch).length && !channelPatches.length) return
    await store.transact((tx) => {
      Object.assign(tx.state, statePatch)
      for (const { id, patch } of channelPatches) {
        const c = tx.getChannel(id)
        if (c) tx.putChannel({ ...c, ...patch })
      }
    }, { silent: true })
    log('warn', `clock moved backwards: clamped future timestamps (${[...Object.keys(statePatch), ...channelPatches.map((c) => c.id)].join(', ')})`)
  }

  /** One heartbeat. Re-entrant calls while one runs return immediately. */
  async function tick() {
    if (stopped || ticking) return
    ticking = true
    try {
      await clampClock()
      if (!operational()) return
      const s = store.getState()
      const cfg = config.get()
      if (!roundJob && isScriptRoundDue({ lastScriptRoundAt: s.lastScriptRoundAt, scriptIntervalMin: cfg.scriptIntervalMin, now: now() })) startRound({ manual: false })
      startMainJob()
      startCompactJob()
      // Channel reports queued while delivery was not possible (the owed configuration request carries them instead).
      if (Array.isArray(/** @type {any} */ (s).pendingRelays) && /** @type {any} */ (s).pendingRelays.length && !(/** @type {any} */ (s).kickoffPending)) void agents.flushPendingRelays?.()
    } catch (err) {
      log('error', 'heartbeat failed', err)
    } finally {
      ticking = false
    }
  }

  return {
    /** Start the heartbeat; the first tick runs immediately (restart catch-up). */
    start() {
      if (started || stopped) return
      started = true
      timer = setIv(() => {
        void tick()
      }, heartbeatMs)
      timer?.unref?.()
      void tick()
    },

    /** Stop: cancel running scripts / wakes and wait for them to settle. */
    async stop() {
      if (stopped) return
      stopped = true
      if (timer !== null) clearIv(timer)
      timer = null
      lifetime.abort(new Error('scheduler stopped'))
      await Promise.allSettled([roundJob, mainJob, compactJob, ...extraJobs, ...channelLocks.values()].filter(Boolean))
    },

    /** Per-channel lock: scripts, script moves and channel deletions of one channel never overlap. */
    withChannelLock,

    /**
     * Run a script round now (bypasses the daily cap for wakes; the runaway
     * guard still applies inside agents). Resolves when the round ends.
     * @returns {Promise<{started:boolean, reason?:string}>}
     */
    async runNow() {
      if (stopped) return { started: false, reason: 'stopped' }
      if (roundJob) return { started: false, reason: 'running' }
      const state = pluginState()
      if (state !== 'ok') return { started: false, reason: refusalReason(state) }
      await startRound({ manual: true })
      return { started: true }
    },

    /**
     * Trial-run one channel's scripts now (no jitter), recording results like
     * a round. For the conversation channel this runs the probe.
     * @param {string} channelId
     */
    async runChannelScripts(channelId) {
      const ch = store.getChannel(channelId)
      if (!ch || ch.deleted) return []
      if (ch.builtin === 'conversation') {
        const p = track(probeConversation(), 'conversation probe')
        const t = now()
        const n = await p
        return [{ scriptId: CONVERSATION_CHANNEL_ID, ok: typeof n === 'number', error: typeof n === 'number' ? null : 'probe failed', itemCount: typeof n === 'number' ? n : 0, durationMs: now() - t }]
      }
      let sandboxOk = false
      try {
        sandboxOk = await runScript.available()
      } catch (err) {
        log('warn', 'sandbox availability check failed', err)
      }
      const job = runChannelScriptsInternal(channelId, { signal: lifetime.signal, jitter: false, sandboxOk })
      track(job, `trial run of ${channelId}`)
      const results = await job.catch(() => [])
      return results.map((r) => ({ scriptId: r.scriptId, ok: r.ok, error: r.error, itemCount: r.itemCount, durationMs: r.durationMs, stdoutPreview: r.stdoutPreview, stderrTail: r.stderrTail }))
    },

    /**
     * Wake one channel now for a self-check (POST /channels/:id/wake). Not held
     * back by the daily cap; the runaway guard still applies. The conversation
     * channel first runs its zero-model probe and is woken only with content.
     * @param {string} channelId
     * @returns {Promise<{started:boolean, reason?:string, ok?:boolean, error?:string|null}>}
     */
    /**
     * Wake a channel right after its scripts ran (td_channel_run_scripts with
     * wake): it handles its pending items, or checks its source when it has no
     * scripts. Does not wait for the turn; the turn's result is relayed to the
     * main conversation as usual. Allowed during the configuration turn; the
     * daily budget and agentConcurrency apply.
     * @param {string} channelId
     * @returns {{woken:boolean, reason:string}}
     */
    trialWake(channelId) {
      if (stopped) return { woken: false, reason: 'stopped' }
      const st = pluginState()
      if (st !== 'ok') return { woken: false, reason: refusalReason(st) }
      const ch = store.getChannel(channelId)
      if (!ch || ch.deleted) return { woken: false, reason: 'gone' }
      if (!ch.enabled) return { woken: false, reason: 'disabled' }
      if (!wakeAllowed(false)) return { woken: false, reason: 'budget' }
      if (activeWakes >= Math.max(1, config.get().agentConcurrency)) return { woken: false, reason: 'concurrency' }
      if (agents.channelStatus?.(channelId)?.idle === false) return { woken: false, reason: 'busy' }
      const reason = ch.pending.length ? 'pending' : ch.builtin === CONVERSATION_CHANNEL_ID ? null : ch.scripts.length ? 'self-check' : 'no-script'
      if (!reason) return { woken: false, reason: 'nothing' }
      track(wakeChannel(channelId, reason, { signal: lifetime.signal, manual: false, duringKickoff: true }), `trial wake ${channelId}`)
      return { woken: true, reason }
    },

    async wakeNow(channelId) {
      if (stopped) return { started: false, reason: 'stopped' }
      const st = pluginState()
      if (st !== 'ok') return { started: false, reason: refusalReason(st) }
      const ch = store.getChannel(channelId)
      if (!ch || ch.deleted || !ch.enabled) return { started: false, reason: 'gone' }
      if (ch.builtin === CONVERSATION_CHANNEL_ID) {
        try {
          await track(probeConversation(), 'conversation probe')
        } catch {
          return { started: false, reason: 'error' }
        }
        if (!(store.getChannel(channelId)?.pending.length)) return { started: false, reason: 'nothing' }
      }
      const cur = store.getChannel(channelId)
      if (!cur) return { started: false, reason: 'gone' }
      const reason = cur.pending.length ? 'pending' : cur.scripts.length ? 'self-check' : 'no-script'
      const res = /** @type {any} */ (await track(wakeChannel(channelId, reason, { signal: lifetime.signal, manual: true }), `manual wake ${channelId}`))
      if (res?.busy) return { started: false, reason: 'busy' }
      if (res?.skipped) return { started: false, reason: res.skipped === 'budget' ? 'error' : res.skipped }
      return { started: true, ok: Boolean(res?.ok), error: res?.error ?? null }
    },

    /**
     * Start the configuration request right after POST /main/create. Resolves
     * as soon as the message is in the main conversation ('started') or the
     * attempt ended without delivering it ('deferred': the next heartbeat
     * retries); the turn itself runs on.
     * 'none': nothing was owed (or it was for a conversation that is gone).
     * @returns {Promise<'started'|'deferred'|'none'>}
     */
    kickoff() {
      if (stopped) return Promise.resolve('deferred')
      if (!(/** @type {any} */ (store.getState()).kickoffPending)) return Promise.resolve('none')
      return new Promise((resolve) => {
        let settled = false
        const done = (/** @type {'started'|'deferred'} */ v) => {
          if (!settled) {
            settled = true
            resolve(v)
          }
        }
        if (mainJob) {
          // A heartbeat job holds the main agent: it runs the kickoff first.
          done('deferred')
          return
        }
        const job = runKickoff({ onSent: () => done('started') })
          .then((r) => {
            if (mainJob === job) mainJob = null
            done(r.result === null ? 'none' : r.result?.calls > 0 || r.result?.ok ? 'started' : 'deferred')
          })
          .catch((err) => {
            if (mainJob === job) mainJob = null
            log('error', 'configuration request failed', err)
            done('deferred')
          })
        mainJob = job
        track(job, 'configuration request')
      })
    },

    isRoundRunning: () => roundJob !== null,

    nextScriptRoundAt() {
      const s = store.getState()
      return nextScriptRoundAt({ lastScriptRoundAt: s.lastScriptRoundAt, scriptIntervalMin: config.get().scriptIntervalMin, now: now(), operational: operational() })
    },

    /** Exposed for tests and diagnostics. */
    tick,
  }
}

/** @typedef {ReturnType<typeof createScheduler>} Scheduler */
