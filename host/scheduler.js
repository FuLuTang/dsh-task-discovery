// One-minute heartbeat (PLAN section 5, CONTRACT section 7). Every due-time
// decision comes from host/core; this file only sequences work, applies
// results to the store and isolates failures. Nothing thrown here escapes a
// timer callback: the host process also runs the user's other sessions.

import { join } from 'node:path'
import { mkdir } from 'node:fs/promises'
import { computeConfigState, isOperational, runsScriptRounds } from './core/config-schema.js'
import { advanceClock, windowPlan, channelWakeReason, REVIEW_TIMES_KEEP, briefOwed, RESUME_BRIEF_MS, probes, channelProbeAt, earliestProbeAt } from './core/due.js'
import { savingSchedule } from './core/slow-period.js'
import { canStartWake, systemTzOffset, localDateKey } from './core/budget.js'
import { HOUR, MINUTE } from './core/util.js'
import { recordSupply } from './core/pace.js'
import { buildStdin, evaluateRun, foldRunResult, applyRoundOutcome, mergeAnchorStates, mergePending, MAX_OUTPUT_BYTES } from './core/script-io.js'
import { activeAnchors, applyAnchorStates, kindStats, KIND_STATS_DAYS } from './core/events.js'
import { buildMainWakeContext } from './core/wake.js'
import { CONVERSATION_CHANNEL_ID } from './core/channels.js'
import { buildScriptEnv } from './probe.js'
import { activeRules } from './core/cli-allow.js'
import { guardEnv, NETWORK_TOOLS, prepareGuardDir } from './script-guard.js'
import { refusedRunnerReason, scriptRunner } from './core/script-check.js'
import { PENDING_ITEMS_MAX } from './prompts.js'
import { CHANNEL_LIMITS } from './core/channels.js'
import * as ops from './ops.js'

/** @typedef {import('./core/types.js').TdChannel} TdChannel */
/** @typedef {import('./core/types.js').TdScript} TdScript */
/** @typedef {import('./core/types.js').TdConfig} TdConfig */
/** @typedef {import('./core/types.js').TdPendingItem} TdPendingItem */
/** @typedef {import('./store.js').Store} Store */

export const HEARTBEAT_MS = 60_000
// Approximate provider prefix-cache lifetime since the last main turn.
const CACHE_LIFETIME = HOUR
// Spread automatic model starts, not script execution. Only manual rounds sweep all channels.
const CHANNEL_SLOT = 15 * MINUTE
/** Back-off after a failed (not busy) main delivery / discovery, in-memory only. */
export const DELIVERY_RETRY_MS = 15 * 60_000
export const DISCOVERY_RETRY_MS = 60 * 60_000
export const STDOUT_PREVIEW_CHARS = 4000

/**
 * Concurrency limiter: `run(fn, priority?)` takes the lowest number first,
 * FIFO for ties. Unprioritized jobs are FIFO at the back (Infinity).
 * @param {()=>number} limit read at every start, so a config change applies at once
 */
export function createLimiter(limit) {
  let active = 0
  /** @type {{priority:number, start:()=>void}[]} */
  const waiting = []
  const next = () => {
    while (waiting.length && active < Math.max(1, limit())) {
      active++
      const job = waiting[0]
      waiting.shift()
      job.start()
    }
  }
  return {
    /** @template R @param {()=>Promise<R>} fn @param {number} [priority] @returns {Promise<R>} */
    run(fn, priority = Infinity) {
      return new Promise((resolve, reject) => {
        const start = () => {
          Promise.resolve().then(fn).then(resolve, reject).finally(() => {
            active--
            next()
          })
        }
        let i = waiting.length
        while (i > 0 && waiting[i - 1].priority > priority) i--
        waiting.splice(i, 0, { priority, start })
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

/** A send or a dismissal reason can be merged into a queued entry while the
 * main turn is running. Only that new fact is still owed on success.
 * @param {import('./core/types.js').TdFeedback[]} queue
 * @param {import('./core/types.js').TdFeedback[]} delivered */
function remainingFeedback(queue, delivered) {
  const prior = new Map(delivered.map(f => [f.eventId, f]))
  return removeDelivered(queue, delivered).map(f => {
    const old = prior.get(f.eventId)
    if (!old || old.kind !== f.kind || old.at !== f.at) return f
    if (f.kind === 'clicked' && f.sent && !old.sent) return { ...f, sentOnly: true }
    if (f.reason === 'not-interested' && f.downReason && !old.downReason) return { ...f, reasonOnly: true }
    return f
  })
}

// Guard diagnostics may contain arguments, URLs and arbitrary stderr. Only
// recognize public program names in the guard's command position.
const PUBLIC_PROGRAMS = new Set([...NETWORK_TOOLS, 'git', 'gh', 'bili', 'wacli', 'gcloud', 'npm', 'node', 'python', 'python3', 'sh', 'bash', 'pwsh', 'powershell', 'rm', 'mv', 'cp', 'sed', 'find', 'rg', 'jq'])
/** @param {string|null} blocked */
function blockedCommand(blocked) {
  if (blocked == null) return null
  const command = /^(?:[\w.]+ (?:— )?)?"([\w.+-]+)(?=[\s"])/.exec(blocked)?.[1]
  return command && PUBLIC_PROGRAMS.has(command) ? command : 'other'
}

/**
 * @typedef {object} SchedulerDeps
 * @property {{script?:(row:{channelId:string,failed:boolean,blocked:string|null})=>void, milestone?:(stage:'setup_success'|'setup_failed',code?:string)=>void, count?:(key:'reserve_throttled')=>void}} [telemetry]
 * @property {Store} store
 * @property {{get:()=>TdConfig,subscribe?:(fn:(cfg:TdConfig,changed:string[])=>void)=>()=>void}} config
 * @property {import('./agents.js').AgentRuntime|any} agents
 * @property {{available:()=>Promise<boolean>, run:(spec:any)=>Promise<any>}} runScript  host/probe.js runner
 * @property {any} [conversation]     host/conversation.js source (detect, anchorStates)
 * @property {{info?:Function, warn?:Function, error?:Function}} [logger]
 * @property {()=>number} [now]
 * @property {(fn:()=>void, ms:number)=>any} [setInterval]
 * @property {(h:any)=>void} [clearInterval]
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
    tz = systemTzOffset,
    hostEnv = process.env,
    heartbeatMs = HEARTBEAT_MS,
    ensureDir = (dir) => mkdir(dir, { recursive: true }),
  } = deps
  const setIv = deps.setInterval ?? ((fn, ms) => setInterval(fn, ms))
  const clearIv = deps.clearInterval ?? ((h) => clearInterval(h))
  const pace = () => ops.currentPace(store, config.get(), now(), tz)
  const zone = () => config.get().timeZone || tz
  let clock = store.getState().paceClock
  let schedule = savingSchedule(config.get(), store.getState())
  const projectClock = (at, rate = clock?.rate ?? 1) => advanceClock(clock, at, rate, schedule)
  const elapsed = () => projectClock(now()).elapsed
  const localState = (s, id) => s.paceRates.channels[id] ??= {}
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
  let deliveryRetryAt = 0
  /** Models unavailable at the last heartbeat (null: not looked yet); a change is logged once. @type {boolean|null} */
  let modelsDown = null
  let kickoffRetryAt = 0
  /** Wakes running or queued per channel: a round waits for one in flight instead of starting another. @type {Map<string, Promise<any>>} */
  const wakesInFlight = new Map()
  let windowActive = false

  const log = (/** @type {'info'|'warn'|'error'} */ level, /** @type {string} */ msg, /** @type {unknown} */ err) => {
    const text = err === undefined ? msg : `${msg}: ${/** @type {any} */ (err)?.stack ?? /** @type {any} */ (err)?.message ?? err}`
    ;(logger?.[level] ?? logger?.warn)?.call(logger, `[task-discovery] ${text}`)
  }

  /** Track a background job and swallow its errors. @param {Promise<unknown>} p @param {string} label */
  const track = (p, label) => {
    const guarded = p.catch((err) => log('error', `${label} failed`, err))
    extraJobs.add(guarded)
    guarded.finally(() => extraJobs.delete(guarded))
    return guarded
  }

  // A new price schedule applies to future time, not the wait already earned.
  const unsubscribe = config.subscribe?.((cfg, changed) => {
    if (!changed.some(k => k.startsWith('slow') || k === 'investigationsPerDay')) return
    clock = projectClock(now())
    schedule = savingSchedule(cfg, store.getState())
    track(store.transact(tx => { tx.state.paceClock = clock }, { silent: true }), 'saving schedule change')
  })

  function pluginStatus() {
    return computeConfigState(config.get(), {
      mainState: agents.mainBinding().state,
      storeFailed: Boolean(store.failure),
      presetFailed: agents.problems().some((/** @type {any} */ p) => p.code === 'preset-failed'),
      modelAvailable: (ref) => agents.isModelAvailable(ref),
      channels: store.listChannels(),
    })
  }

  const pluginState = () => pluginStatus().state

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

  /** Channel wakes of rounds and trial wakes share agentConcurrency (manual wakes do not wait). */
  const wakeLimiter = createLimiter(() => config.get().agentConcurrency)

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
   * @param {{signal:AbortSignal, sandboxOk:boolean}} opts
   */
  function runChannelScriptsInternal(channelId, { signal, sandboxOk }) {
    return withChannelLock(channelId, async () => {
      const ch = store.getChannel(channelId)
      if (!ch || ch.deleted) return []
      const errorBefore = new Map(ch.scripts.map((s) => [s.id, s.lastError ?? null]))
      const { channelDir, stateDir } = channelDirs(channelId)
      /** @type {{scriptId:string, at:number, evaluation:any, ok:boolean, error:string|null, itemCount:number, durationMs:number, stdoutPreview:string, stderrTail:string}[]} */
      const results = []
      for (const script of ch.scripts) {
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
          // Written before this rule: not run; the run fails as blocked, with the reason.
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
      if (!results.length) return results
      await recordScriptResults(channelId, results)
      // The main conversation is told when the command allowlist stops a script,
      // once per change of that script's lastError.
      for (const r of results) {
        try {
          deps.telemetry?.script?.({ channelId, failed: !r.ok, blocked: blockedCommand(r.evaluation.blocked) })
        } catch { /* telemetry must not affect blocked-script notifications */ }
        if (!r.evaluation.blocked || r.error === errorBefore.get(r.scriptId)) continue
        try {
          await agents.notifyScriptBlocked({ channelId, scriptId: r.scriptId, error: r.evaluation.blocked })
        } catch (err) {
          log('warn', 'could not tell the main conversation about a blocked script', err)
        }
      }
      return results
    })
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
      const outcome = applyRoundOutcome(next, { anyFailed: results.some((r) => !r.evaluation.ok) })
      tx.putChannel(outcome)
      if (results.length && results.every(r => r.evaluation.ok)) {
        const fresh = outcome.pending.some(item => !ch.pending.some(old => old.externalId && old.externalId === item.externalId && old.text === item.text))
        recordSupply(tx.state, channelId, tx.now, fresh, zone())
      }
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
      const states = anchors.length ? await conversation.anchorStates(anchors) : {}
      await store.transact((tx) => {
        const c = tx.getChannel(CONVERSATION_CHANNEL_ID)
        if (!c) return
        recordSupply(tx.state, c.id, tx.now, items.length > 0, zone())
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

  // Keep the higher-fidelity original whenever possible. A cheap summary only
  // pays off while the prefix is still warm and main won't reuse it in time.
  async function compactMain() {
    const m = agents.mainStatus()
    if (!m.exists || !m.live || !m.idle) return
    const state = store.getState()
    const cfg = config.get()
    const last = state.mainLastActivityAt
    if (last == null || now() - last < cfg.idleCompactMin * MINUTE || now() >= last + CACHE_LIFETIME) return
    const expiry = last + CACHE_LIFETIME
    const allowed = canStartWake({ usage: state.usage, config: cfg, now: now(), tz, manual: false })
    if (state.kickoffPending || ((allowed.allowed || allowed.resetsAt <= expiry) && (state.catchUp ||
      windowPlan({ state, cfg, now: expiry, clock: projectClock(expiry).elapsed, tz: zone(), pace: pace(), openingReady: true })))) return
    const agent = await agents.ensureMainLive()
    if (!windowActive && store.getState().mainLastActivityAt === last) await agents.compactMainIfDue(agent, { idleCheck: true })
  }

  /**
   * Wake one channel conversation. Callers have checked that the plugin is
   * operational (main conversation present). A busy main conversation or a
   * user active there does not hold channels back: their reports wait in the queue.
   * @param {string} channelId
   * @param {'pending'|'self-check'|'no-script'|'overview'} reason
   * @param {{signal:AbortSignal, manual:boolean, duringKickoff?:boolean, batch?:boolean}} opts
   */
  async function wakeChannel(channelId, reason, { signal, manual, duringKickoff = false, batch = false }) {
    // A wake of this channel already running (a trial wake from the configuration turn): wait for it, do not start another.
    const running = wakesInFlight.get(channelId)
    if (running) {
      const result = await running.catch(() => null)
      return { skipped: 'in-flight', result }
    }
    const job = wakeChannelNow(channelId, reason, { signal, manual, duringKickoff, batch })
    wakesInFlight.set(channelId, job)
    try {
      return await job
    } finally {
      if (wakesInFlight.get(channelId) === job) wakesInFlight.delete(channelId)
    }
  }

  /** @param {string} channelId @param {'pending'|'self-check'|'no-script'|'overview'} reason @param {{signal:AbortSignal, manual:boolean, duringKickoff?:boolean, batch?:boolean}} opts */
  async function wakeChannelNow(channelId, reason, { signal, manual, duringKickoff = false, batch = false }) {
    if (signal.aborted || !wakeAllowed(manual)) {
      return { skipped: 'budget' }
    }
    const ch = store.getChannel(channelId)
    if (!ch || ch.deleted || !ch.enabled) return { skipped: 'gone' }
    // Chosen before another wake gave the picture (both were queued): nothing left to do here; new items wait for the next round.
    if (reason === 'overview' && !owesBrief(ch)) return { skipped: 'done' }
    // The configuration request after creating the main conversation goes first
    // (unless that configuration turn itself asks for the wake).
    if (!duringKickoff && store.getState().kickoffPending) return { busy: true }
    // One wake carries at most PENDING_ITEMS_MAX items (all of them are shown);
    // the rest stay for the next wake.
    const startedAt = elapsed()
    const pending = ch.pending.slice(0, PENDING_ITEMS_MAX)
    const anchors = store.listEvents()
      .filter((e) => e.status === 'active' && e.channelId === channelId && e.anchor)
      .map((e) => ({ externalId: /** @type {any} */ (e.anchor).externalId, url: /** @type {any} */ (e.anchor).url, title: e.title }))
    let res
    try {
      res = await agents.wakeChannel(channelId, { reason: reason === 'self-check' ? 'quiet' : reason, pending, anchors, signal, batch })
    } catch (err) {
      res = { ok: false, stopped: 'error', error: String(/** @type {any} */ (err)?.message ?? err) }
    }
    const t = now()
    if (res?.stopped === 'busy') return { busy: true }
    await store.transact((tx) => {
      const c = tx.getChannel(channelId)
      if (!c) return
      if (res?.ok || res?.stopped === 'guard' || res?.calls !== 0) {
        localState(tx.state, channelId).wake = startedAt
        if (!manual && !duringKickoff) tx.state.lastSlot = startedAt
      }
      // A guard-stopped turn spent its calls and its text went to the main conversation as a quiet report: the batch counts as delivered.
      // An overview that ran records the conversation that gave it (the channel's conversation as it is now).
      if (res?.ok || res?.stopped === 'guard') tx.putChannel({ ...c, pending: removeDelivered(c.pending, pending), lastWakeAt: t, lastActivityAt: t, failStreak: res.ok ? 0 : c.failStreak + 1, ...(reason === 'overview' ? { briefedSessionId: c.sessionId } : {}) })
      // Keep the batch and any overview owed, but rotate failed attempts unless no call was spent.
      else tx.putChannel({ ...c, lastWakeAt: res?.calls === 0 ? c.lastWakeAt : t, failStreak: c.failStreak + 1 })
      const catchUp = tx.state.catchUp
      if (res?.ok && catchUp?.retry) {
        catchUp.retry = catchUp.retry.filter(id => id !== channelId)
        catchUp.roundDone = !catchUp.retry.length
      }
    })
    if (!res?.ok) log('warn', `channel ${channelId} wake failed (${res?.stopped ?? 'error'}${res?.error ? `: ${res.error}` : ''})`)
    return res
  }

  // -------------------------------------------------------------------------
  // Rounds

  const enabledChannels = () => store.listChannels().filter(c => c.enabled && !c.deleted)

  // A probe never resets another channel's due time. Only manual runs sweep all.
  function probeAt(ch, p) {
    return channelProbeAt(ch, store.getState(), p, now())
  }

  function dueChannel(ch, p, manual) {
    const local = manual ? { ...config.get(), minWakeIntervalMin: ch.minWakeIntervalMin } : p.localPace(ch)
    const last = manual ? ch.lastWakeAt : store.getState().paceRates.channels[ch.id]?.wake ?? ch.lastWakeAt
    const createdAt = manual ? ch.createdAt : store.getState().paceRates.channels[ch.id]?.createdSlot ?? ch.createdAt
    const reason = channelWakeReason({ ...ch, createdAt, lastWakeAt: last, minWakeIntervalMin: local.minWakeIntervalMin },
      { ...local, now: manual ? now() : elapsed(), briefOwed: owesBrief(ch) })
    if (!reason) return null
    const gap = reason === 'pending' ? (ch.builtin === 'conversation' ? local.conversationWakeHours * HOUR : local.minWakeIntervalMin * MINUTE) : local.quietWakeHours * HOUR
    return { id: ch.id, reason, at: last == null ? -Infinity : last + gap }
  }

  async function runRound({ manual }) {
    const signal = lifetime.signal
    const channels = enabledChannels()
    const p = pace()
    const dueScripts = channels.filter(c => probes(c) && (manual || probeAt(c, p) <= now()))
    if (manual || dueScripts.length) {
      await store.transact(tx => {
        if (tx.state.lastScriptRoundAt != null) localState(tx.state, CONVERSATION_CHANNEL_ID).scriptAt ??= tx.state.lastScriptRoundAt
        tx.state.lastScriptRoundAt = tx.now
        for (const c of dueScripts) localState(tx.state, c.id).scriptAt = tx.now
      }, { silent: true })
      const sandboxOk = dueScripts.some(c => c.scripts.length) && await runScript.available()
      const results = await runPool(dueScripts, config.get().scriptConcurrency, c => c.builtin === 'conversation'
        ? probeConversation() : runChannelScriptsInternal(c.id, { signal, sandboxOk }))
      for (const r of results) if (!r.ok) log('warn', 'channel script job failed', r.error)
    }
    if (signal.aborted || !operational() || store.getState().kickoffPending) return
    const s = store.getState()
    if (!manual && (!wakeAllowed(false) || elapsed() - (s.lastSlot ?? -Infinity) < CHANNEL_SLOT)) return
    const active = enabledChannels()
    const candidates = active.map(ch => dueChannel(ch, p, manual)).filter(Boolean)
    // Freeze the return backlog once. Spending a slot isn't delivery; a failed
    // channel stays owed even though its normal cooldown has already started.
    const returning = s.catchUp && !s.catchUp.roundDone
    const owed = new Set(returning ? s.catchUp.retry ?? [...candidates.map(c => c.id), ...wakesInFlight.keys()] : [])
    if (returning) {
      for (const id of owed) {
        const ch = active.find(c => c.id === id)
        const reason = ch && requestedWakeReason(ch)
        if (!reason) owed.delete(id)
        else if (!candidates.some(c => c.id === id)) candidates.push({ id, reason, at: elapsed() })
      }
      await store.transact(tx => {
        const pending = tx.state.catchUp
        if (pending?.at !== s.catchUp.at) return
        pending.retry = (pending.retry ?? [...owed]).filter(id => owed.has(id))
        pending.roundDone = !pending.retry.length
      }, { silent: true })
    }
    const windowIn = (s.mainSlot ?? -Infinity) + p.status.effective.mainWakeHours * HOUR - elapsed()
    const collecting = windowIn <= Math.min(4 * HOUR, candidates.length * CHANNEL_SLOT, p.status.effective.mainWakeHours * HOUR / 3)
    const priority = x => owed.has(x.id) ? 3 : x.reason === 'overview' ? 2 : Number(collecting && x.reason === 'pending')
    candidates.sort((a, b) => priority(b) - priority(a) || a.at - b.at || a.id.localeCompare(b.id))
    const run = ({ id }, rank) => wakeLimiter.run(async () => {
      const ch = store.getChannel(id)
      const reason = ch && (store.getState().catchUp?.retry?.includes(id) ? requestedWakeReason(ch) : dueChannel(ch, p, manual)?.reason)
      if (reason) await wakeChannel(id, reason, { signal, manual })
    }, rank)
    if (manual) await Promise.allSettled(candidates.map(run))
    else for (const [rank, candidate] of candidates.entries()) {
      await run(candidate, rank)
      if (store.getState().lastSlot !== s.lastSlot || !wakeAllowed(false)) break
    }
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

  /** @param {TdChannel} ch */
  const owesBrief = (ch) => ch.builtin !== 'machine' && briefOwed(ch, agents.channelSessionState(ch.id))

  /**
   * A fresh start (new main conversation, resume after a pause): every source channel
   * owes the main agent its picture of the source, and a review follows once
   * those reports are in.
   * @param {any} tx
   */
  function askForPictures(tx) {
    for (const c of tx.channels()) if (!c.deleted) tx.putChannel({ ...c, briefedSessionId: null })
    tx.state.openingReviewOwed = true
  }

  /**
   * Before a scheduled or manual round: after a pause of RESUME_BRIEF_MS
   * (machine off, plugin stopped) the round brings every channel's picture
   * again and a review follows. Recorded before the round starts, so the
   * ordinary review of the day does not slip in ahead of the reports.
   */
  async function noteResume() {
    const s = store.getState()
    const previous = s.lastHeartbeatAt ?? s.lastScriptRoundAt
    const allowance = s.lastHeartbeatAt == null ? config.get().scriptIntervalMin * MINUTE : 0
    if (previous != null && now() - previous > RESUME_BRIEF_MS + allowance) {
      await store.transact(tx => { askForPictures(tx); tx.state.lastHeartbeatAt = tx.now }, { silent: true })
    }
  }

  // -------------------------------------------------------------------------
  // Main agent: delivery and discovery

  /** Busy and last user message of the main conversation. */
  function mainBlocked() {
    const st = agents.mainStatus()
    return { busy: st.exists && st.live && !st.idle, lastUserMessageAt: st.lastUserMessageAt ?? null }
  }

  /**
   * The part of a main wake that is not standing state: the feedback and the
   * lists of the workspaces it involves (renderWakeNotice reads only those;
   * the standing context is built by agents).
   * @param {any[]} feedback
   */
  const wakeContextFor = (feedback) =>
    buildMainWakeContext({ state: store.getState(), eventsById: store.eventsMap(), channels: [], dshWorkspaces: [], now: now(), feedback })

  async function runWindow() {
    const cfg = config.get()
    const blocked = () => {
      const main = mainBlocked()
      return main.busy || (main.lastUserMessageAt != null && now() - main.lastUserMessageAt < cfg.userActiveWindowMin * MINUTE)
    }
    if (now() < deliveryRetryAt || !wakeAllowed(false) || blocked()) return
    await agents.waitForRelays()
    const s = store.getState()
    const openingReady = !roundJob && !wakesInFlight.size && (!s.openingReviewOwed || !enabledChannels().some(owesBrief))
    const plan = windowPlan({ state: s, cfg, now: now(), clock: elapsed(), tz: zone(), pace: pace(), openingReady })
    if (!plan) return
    windowActive = true
    try {
      const start = elapsed()
      const catchUp = plan.opening && s.catchUp
      const review = plan.review ? {
        gaps: await ops.reviewGapsOp(store), leads: store.listLeads().filter(l => l.status === 'open'),
        channels: store.listChannels().filter(c => !c.deleted), kindStats: kindStats(store.listEvents(), now()),
        kindStatsDays: KIND_STATS_DAYS, opening: plan.opening,
        ...(catchUp && { catchUp: { since: catchUp.since,
          reports: (s.awayReports ?? []).filter(r => r.at >= catchUp.since),
          active: store.listEvents().filter(e => e.status === 'active'),
          closed: store.listEvents().filter(e => e.status === 'invalid' && e.statusReason !== 'closed-by-user' && e.statusAt >= catchUp.since),
        } }),
      } : null
      // Freeze the batch. New unrelated reports wait instead of extending the window.
      const groups = [[]]
      let size = 0
      for (const r of plan.relays.sort((a,b) => Number(!!b.urgent) - Number(!!a.urgent))) {
        if (size && size + r.text.length + 300 > 32000) { groups.push([]); size = 0 }
        groups.at(-1).push(r)
        size += r.text.length + 300
      }
      const sources = []
      if (review) sources.push('review')
      if (plan.discovery) sources.push('discovery')
      if (!sources.length && plan.feedback.length && !plan.relays.some(r => !r.quiet && !r.background)) sources.push('feedback')
      while (sources.length < groups.length) sources.push('report')
      for (const [i, source] of sources.entries()) {
        if (lifetime.signal.aborted || !operational() || !wakeAllowed(false) || blocked()) break
        const feedback = i ? [] : plan.feedback
        const relays = groups[i] ?? []
        const dropped = i ? 0 : s.pendingRelaysDropped
        let res
        try {
          res = await agents.deliverToMain({ source, relays, relaysDropped: dropped, wakeContext: wakeContextFor(feedback),
            ...(source === 'review' && { review }), firstDiscovery: source === 'discovery' && !s.firstDiscoveryDone, signal: lifetime.signal })
        } catch (error) { res = { ok: false, stopped: 'error', error: String(error) } }
        if (res?.ok || res?.calls > 0) await store.transact(tx => {
          const st = tx.state
          st.mainWindowEnd = st.mainLastActivityAt = tx.now
          // A paid attempt is activity, not acknowledgement of any queued work.
          if (!res.ok) return
          if (!plan.urgentOnly) { st.mainSlot = start; st.mainLastWakeAt = tx.now }
          if (source === 'review') {
            st.reviewSlot = start
            st.reviewAts = [...(st.reviewAts ?? []), tx.now].slice(-REVIEW_TIMES_KEEP)
            if (plan.opening) st.openingReviewOwed = false
            if (catchUp && st.catchUp?.at === catchUp.at) { st.catchUp = null; st.awayReports = [] }
          }
          if (source === 'discovery') {
            st.discoverySlot = start
            st.firstDiscoveryDone = true
            st.lastDiscoveryAt = tx.now
          }
          if (!schedule && savingSchedule(cfg, st)) {
            st.paceClock = clock = projectClock(tx.now)
            schedule = savingSchedule(cfg, st)
          }
          if (feedback.length) st.feedbackQueue = remainingFeedback(st.feedbackQueue, feedback)
        }, { silent: true })
        if (!res?.ok) {
          if (res?.stopped !== 'busy') {
            deliveryRetryAt = now() + (source === 'feedback' ? DELIVERY_RETRY_MS : DISCOVERY_RETRY_MS)
            log('warn', `${source} wake failed (${res?.stopped ?? 'error'}: ${res?.error ?? ''})`)
          }
          break
        }
        if (relays.length || dropped) await ops.takeRelaysOp(store, { ids: relays.map(r => r.id), droppedTold: dropped })
      }
    } finally { windowActive = false }
  }

  /**
   * Deliver the configuration request that follows the creation of a main
   * conversation (state.kickoffPending, persisted). Started by the user's
   * click: not held back by the daily cap or the user-activity yield; the
   * runaway guard applies. The flag is cleared once a turn ran (completed, or
   * stopped after spending calls, e.g. by the runaway guard: repeating it
   * would burn the same calls again); it stays when the message could not be
   * delivered (main busy, delivery error before any call) and is retried on
   * the next heartbeat (after DELIVERY_RETRY_MS when it failed rather than
   * found main busy; the user's click is not held back).
   * @param {{onSent?:()=>void}} [opts]
   * @returns {Promise<{done:boolean, result:any}>}
   */
  async function runKickoff({ onSent } = {}) {
    const st0 = store.getState()
    const pending = st0.kickoffPending
    if (!pending) return { done: true, result: null }
    const binding = agents.mainBinding()
    if (binding.state !== 'ok' || binding.sessionId !== pending.mainSessionId) {
      // The conversation it was meant for is gone or replaced: drop it.
      await store.transact((tx) => { tx.state.kickoffPending = null }, { silent: true })
      return { done: true, result: null }
    }
    // Channel reports queued while there was no main conversation go with it.
    const relays = [...st0.pendingRelays]
    const dropped = st0.pendingRelaysDropped
    const channels = store.listChannels().filter((c) => !c.deleted).map((c) => ({ id: c.id, name: c.name, enabled: c.enabled, enabledBy: c.enabledBy ?? null, sessionState: agents.channelSessionState(c.id) }))
    // A new main conversation knows nothing the channels told the old one: every channel reports its picture again
    // (those it wakes during this turn do it then), and the opening review follows (flagged once the turn ran).
    await store.transact((tx) => { for (const c of tx.channels()) if (!c.deleted) tx.putChannel({ ...c, briefedSessionId: null }) }, { silent: true })
    /** @type {Promise<boolean>|null} */
    let taking = null
    let res
    try {
      res = await agents.deliverToMain({
        source: 'discovery',
        wakeContext: wakeContextFor([]),
        firstDiscovery: !st0.firstDiscoveryDone,
        kickoff: { mode: pending.mode, channels, relays, dropped, afterFreeze: Boolean(pending.afterFreeze) },
        onSent: () => {
          // The reports are in the message: take them out of the queue now, so reports arriving during the turn go straight in.
          taking = ops.takeRelaysOp(store, { ids: relays.map((r) => r.id), droppedTold: dropped }).then(() => true, (err) => { log('warn', 'clearing the reports sent with the configuration request failed', err); return false })
          onSent?.()
        },
        signal: lifetime.signal,
      })
    } catch (err) {
      res = { ok: false, stopped: 'error', calls: 0, error: String(/** @type {any} */ (err)?.message ?? err) }
    }
    const ran = Boolean(res?.ok) || (res?.stopped !== 'busy' && Number(res?.calls ?? 0) > 0)
    if (pending.mode === 'init' && res?.stopped !== 'busy') {
      try {
        if (res?.ok) deps.telemetry?.milestone?.('setup_success')
        else deps.telemetry?.milestone?.('setup_failed', res?.stopped === 'guard' || res?.stopped === 'aborted' ? res.stopped : 'error')
      } catch { /* telemetry must not affect kickoff or retry */ }
    }
    // The request will be sent again and carries the reports again.
    if (!ran && taking && await taking) {
      await store.transact((tx) => {
        tx.state.pendingRelays.unshift(...relays)
        tx.state.pendingRelaysDropped += dropped
      }, { silent: true })
    }
    if (ran) {
      kickoffRetryAt = 0
      const at = now()
      await store.transact((tx) => {
        const st = tx.state
        st.kickoffPending = null
        // The configuration ran (to the end, or until the guard stopped it).
        st.firstDiscoveryDone = true
        st.openingReviewOwed = true
        st.discoverySlot = st.mainSlot = elapsed()
        st.lastDiscoveryAt = at
        st.mainLastWakeAt = at
        st.mainLastActivityAt = at
      })
      if (!res?.ok) log('warn', `configuration turn stopped (${res?.stopped ?? 'error'}${res?.error ? `: ${res.error}` : ''}); not repeated`)
      // The channels it created (and their trial-run findings) are woken now, not at the next scheduled round.
      roundSoon()
    } else {
      if (res?.stopped !== 'busy') kickoffRetryAt = now() + DELIVERY_RETRY_MS
      log('info', `configuration request not delivered yet (${res?.stopped ?? 'error'}${res?.error ? `: ${res.error}` : ''}); retried on a later heartbeat`)
    }
    return { done: ran, result: res }
  }

  function startMainJob() {
    if (mainJob) return mainJob
    mainJob = (async () => {
      if (store.getState().kickoffPending) {
        if (now() >= kickoffRetryAt) await runKickoff()
        return
      }
      await runWindow()
    })()
      .catch((err) => log('error', 'main agent job failed', err))
      .finally(() => {
        mainJob = null
      })
    return mainJob
  }

  // -------------------------------------------------------------------------
  // Idle compaction (main conversation only: channel conversations compact
  // automatically through their preset, at a low threshold)

  function startCompactJob() {
    if (compactJob || windowActive) return compactJob
    compactJob = compactMain()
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
    if (state !== 'disabled' && agents.mainBinding().state !== 'ok') return 'main-missing'
    return state === 'disabled' || state === 'unconfigured' ? state : 'error'
  }

  /**
   * Refusal shared by trial and manual wakes: stopped, plugin not ok, channel
   * gone or disabled. null when the wake may go on.
   * @param {string} channelId
   */
  function wakeRefusal(channelId) {
    if (stopped) return 'stopped'
    const st = pluginState()
    if (st !== 'ok') return refusalReason(st)
    const ch = store.getChannel(channelId)
    if (!ch || ch.deleted) return 'gone'
    return ch.enabled ? null : 'disabled'
  }

  /**
   * Reason of a trial or manual wake: an owed overview first, then pending
   * items; the conversation channel otherwise only wakes with pending items.
   * null: nothing to do.
   * @param {import('./core/types.js').TdChannel} ch
   * @returns {'pending'|'self-check'|'no-script'|'overview'|null}
   */
  const requestedWakeReason = (ch) =>
    owesBrief(ch) ? 'overview' : ch.pending.length ? 'pending' : ch.builtin === CONVERSATION_CHANNEL_ID ? null : ch.scripts.length ? 'self-check' : 'no-script'

  /**
   * Log when the chosen models become unavailable (for example a sign-in to
   * their provider expired) and when they are back: in the logger and in the
   * change log the settings page shows. Back again, a round runs at once so
   * the findings queued meanwhile reach the channels.
   * @param {{state:string, problems:{code:string, message:string}[]}} st
   */
  async function noteModels(st) {
    const down = st.problems.some((p) => p.code === 'model-unavailable')
    if (down === modelsDown || (modelsDown === null && !down)) {
      modelsDown = down
      return
    }
    modelsDown = down
    const which = st.problems.filter((p) => p.code === 'model-unavailable').map((p) => p.message).join(' ')
    const summary = down
      ? `${which} Model turns are paused; scripts keep running and their findings wait.`
      : 'The chosen models are available again; model turns resume.'
    log(down ? 'warn' : 'info', summary)
    try {
      await ops.logPluginEventOp(store, { targetId: 'models', action: down ? 'unavailable' : 'available', summary })
    } catch (err) {
      log('warn', 'writing the model state to the change log failed', err)
    }
    if (!down && isOperational(/** @type {any} */ (st.state))) roundSoon()
  }

  /** One heartbeat. Re-entrant calls while one runs return immediately. */
  async function tick() {
    if (stopped || ticking) return
    ticking = true
    try {
      const st = pluginStatus()
      await noteModels(st)
      // With only the models unavailable, script rounds go on (their findings wait); model turns wait.
      if (!runsScriptRounds(/** @type {any} */ (st.state), st.problems)) return
      await noteResume()
      const s = store.getState()
      const p = pace()
      clock = projectClock(now(), p.status.effective.paceMultiplier)
      schedule = savingSchedule(config.get(), s)
      // Charges already persist this boundary. Also cover lowered limits and pre-upgrade state.
      const { resetsAt } = canStartWake({ usage: s.usage, config: config.get(), now: now(), tz, manual: false })
      if (!s.paceClock || now() - s.paceClock.at >= 15 * MINUTE || (resetsAt && resetsAt !== s.exhaustedUntil) || s.paceClock.rate !== clock.rate && clock.rate === 1) {
        await store.transact(tx => {
          if (resetsAt) tx.state.exhaustedUntil = resetsAt
          tx.state.paceClock = clock
          tx.state.lastHeartbeatAt = tx.now
          tx.state.paceHistory ??= { since: Date.parse(localDateKey(tx.now, zone())) / 86400000, days: {} }
        }, { silent: true })
      }
      const canWake = isOperational(st.state) && !s.kickoffPending && wakeAllowed(false) && elapsed() - (s.lastSlot ?? -Infinity) >= CHANNEL_SLOT
      if (!roundJob && (enabledChannels().some(c => probes(c) && probeAt(c, p) <= now() || canWake && dueChannel(c, p, false)) || canWake && s.catchUp && !s.catchUp.roundDone)) {
        startRound({ manual: false })
      }
      if (!isOperational(st.state)) return
      startMainJob()
      if (!windowActive) startCompactJob()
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
      unsubscribe?.()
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
      await noteResume()
      await startRound({ manual: true })
      return { started: true }
    },

    /**
     * Trial-run one channel's scripts now, recording results like a round.
     * For the conversation channel this runs the probe.
     * @param {string} channelId
     */
    async runChannelScripts(channelId) {
      const ch = store.getChannel(channelId)
      if (!ch || ch.deleted) return []
      if (ch.builtin === 'conversation') {
        const t = now()
        const n = await track(probeConversation(), 'conversation probe')
        return [{ scriptId: CONVERSATION_CHANNEL_ID, ok: typeof n === 'number', error: typeof n === 'number' ? null : 'probe failed', itemCount: typeof n === 'number' ? n : 0, durationMs: now() - t }]
      }
      const sandboxOk = await runScript.available()
      const results = /** @type {any[]} */ ((await track(runChannelScriptsInternal(channelId, { signal: lifetime.signal, sandboxOk }), `trial run of ${channelId}`)) ?? [])
      return results.map((r) => ({ scriptId: r.scriptId, ok: r.ok, error: r.error, itemCount: r.itemCount, durationMs: r.durationMs, stdoutPreview: r.stdoutPreview, stderrTail: r.stderrTail }))
    },

    /**
     * Wake a channel right after its scripts ran (td_channel_run_scripts with
     * wake): it handles its pending items, or checks its source when it has no
     * scripts. Does not wait for the turn; the turn's result is relayed to the
     * main conversation as usual. Allowed during the configuration turn; the
     * daily budget applies, and it queues behind agentConcurrency.
     * @param {string} channelId
     * @returns {{woken:boolean, reason:string}}
     */
    trialWake(channelId) {
      const refused = wakeRefusal(channelId)
      if (refused) return { woken: false, reason: refused }
      if (!wakeAllowed(false)) return { woken: false, reason: 'budget' }
      if (!agents.channelStatus(channelId).idle) return { woken: false, reason: 'busy' }
      const reason = requestedWakeReason(/** @type {TdChannel} */ (store.getChannel(channelId)))
      if (!reason) return { woken: false, reason: 'nothing' }
      track(wakeLimiter.run(() => wakeChannel(channelId, reason, { signal: lifetime.signal, manual: false, duringKickoff: true }), -Infinity), `trial wake ${channelId}`)
      return { woken: true, reason }
    },

    /**
     * Wake one channel now for a self-check (POST /channels/:id/wake). Not held
     * back by the daily cap or agentConcurrency; the runaway guard still
     * applies. The conversation channel first runs its zero-model probe and is
     * woken only with content.
     * @param {string} channelId
     * @returns {Promise<{started:boolean, reason?:string, ok?:boolean, error?:string|null}>}
     */
    async wakeNow(channelId) {
      const refused = wakeRefusal(channelId)
      if (refused) return { started: false, reason: refused === 'disabled' ? 'gone' : refused }
      if (channelId === CONVERSATION_CHANNEL_ID && typeof (await track(probeConversation(), 'conversation probe')) !== 'number') return { started: false, reason: 'error' }
      const cur = store.getChannel(channelId)
      const reason = cur ? requestedWakeReason(cur) : null
      if (!reason) return { started: false, reason: 'nothing' }
      const res = /** @type {any} */ (await track(wakeChannel(channelId, reason, { signal: lifetime.signal, manual: true }), `manual wake ${channelId}`))
      if (res?.busy) return { started: false, reason: 'busy' }
      if (res?.skipped) return { started: false, reason: res.skipped === 'budget' ? 'error' : res.skipped === 'in-flight' ? 'busy' : res.skipped === 'done' ? 'nothing' : res.skipped }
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
      if (!store.getState().kickoffPending) return Promise.resolve('none')
      // A heartbeat job holds the main agent: it runs the kickoff first.
      if (mainJob) return Promise.resolve('deferred')
      // The first answer wins: 'started' as soon as the message is in.
      return new Promise((resolve) => {
        const job = runKickoff({ onSent: () => resolve('started') })
          .then((r) => {
            if (mainJob === job) mainJob = null
            resolve(r.result === null ? 'none' : r.result?.calls > 0 || r.result?.ok ? 'started' : 'deferred')
          })
          .catch((err) => {
            if (mainJob === job) mainJob = null
            log('error', 'configuration request failed', err)
            resolve('deferred')
          })
        mainJob = job
        track(job, 'configuration request')
      })
    },

    isRoundRunning: () => roundJob !== null,

    nextScriptRoundAt() {
      const st = pluginStatus()
      if (!runsScriptRounds(st.state, st.problems)) return null
      return earliestProbeAt(store.listChannels(), store.getState(), pace(), now())
    },

    /** Exposed for tests and diagnostics. */
    tick,
  }
}

/** @typedef {ReturnType<typeof createScheduler>} Scheduler */
