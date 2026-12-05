// Which turns belong to the plugin, decided from the session log: a plugin
// turn is the turn that admitted the plugin's own message (matched by message
// id), not "the next turn/start". Metering, the runaway guard, approval
// switching and turn-source decisions are bound to that turn and last until
// its own turn/end, independent of how long the plugin waits for it.
//
// A message that is never admitted is settled too ("abandoned"): when it has
// left the inbox without being admitted while the agent is idle, when a turn
// ends without admitting it, or when the waiter gives up. Settling ends the
// record exactly once (the end hook restores approval and releases state).
//
// Descendant sessions are attributed when they are created: only a
// subagent-origin session whose direct parent is the plugin session of a
// running plugin turn, or a session already attributed to that turn, and that
// was created after the turn started. Unattributed intermediates are never
// crossed. Attributed descendants are metered and cancelled when the plugin
// turn ends, including ones that call the model only afterwards.
//
// No DSH imports; time and lookups are injected.

import { meterAssistantMessage, meterTick, newTurnMeter, textOfContent, usageDelta } from './turns.js'

/** Ancestor walk limit (restriction lookups in agents.js). */
export const MAX_DEPTH = 16
/** An idle agent whose inbox no longer holds the message gets this long to admit it. */
export const ADMIT_GRACE_MS = 3_000

/**
 * @typedef {{parentSession?:string|null, origin?:string|null, createdAt?:number|null}} HeaderInfo
 *
 * @typedef {object} PluginTurn
 * @property {string} sessionId
 * @property {any} agent
 * @property {string|null} messageId id of the plugin's own message
 * @property {number|null} turn      turn number once the message was admitted
 * @property {number} startedAt
 * @property {import('./turns.js').TurnMeter} meter
 * @property {{budgetDaily:number, guardCalls:number, guardMin:number}} config
 * @property {any} meta              caller data (wake source, ...)
 * @property {boolean} ended
 * @property {unknown} endReason
 * @property {Promise<unknown>} done  resolves with the turn/end (or abandonment) reason
 * @property {string} lastText
 * @property {string[]} texts      every visible text of the turn, in order
 * @property {Set<string>} children descendant session ids attributed to this turn
 * @property {number|null} leftInboxAt first time the message was seen outside the inbox
 */

/**
 * Whether a user/message was sent by the user personally (the GUI prompt of
 * the owner): source kind 'user' without a `principal` (DSH records a
 * principal only for a caller other than the owner). The plugin's own
 * messages carry the kind 'task-discovery'.
 * @param {any} data user/message data
 */
export function isOwnerMessage(data) {
  const s = data?.source
  // 'retry' is the owner's retry button (empty content), same principal rule.
  return (s?.kind === 'user' || s?.kind === 'retry') && !s.principal
}

/**
 * The open turn of a session reconstructed from its event log (after a
 * reload, when the tracker did not see the turn start): its number and
 * whether the admitted messages include the user's own. null when no turn
 * is open or the log cannot be read.
 * @param {readonly any[]|null|undefined} events
 * @returns {{turn:number, user:boolean}|null}
 */
export function openTurnFromLog(events) {
  if (!Array.isArray(events)) return null
  /** @type {{turn:number, user:boolean}|null} */
  let open = null
  for (const e of events) {
    if (e?.type === 'turn/start' && typeof e.data?.turn === 'number') open = { turn: e.data.turn, user: false }
    else if (e?.type === 'turn/end' && open && e.data?.turn === open.turn) open = null
    else if (e?.type === 'user/message' && open && isOwnerMessage(e.data)) open.user = true
  }
  return open
}

/**
 * @param {object} deps
 * @param {()=>number} deps.now
 * @param {(delta:ReturnType<typeof usageDelta>)=>void} deps.onUsage
 * @param {()=>number} deps.todayCalls
 * @param {(sid:string, why:string)=>void} deps.cancel  cancel the running turn, keeping queued input
 * @param {(sid:string)=>boolean} [deps.isRunning]
 * @param {(rec:PluginTurn, agent:any)=>boolean|null} [deps.inInbox] whether the plugin's message is still queued (null = unknown)
 * @param {(rec:PluginTurn, agent:any)=>void} [deps.removeFromInbox]  exact removal of the plugin's own queued message
 * @param {(sid:string)=>any} [deps.agentOf] live agent of a session (records may be registered before the agent exists)
 * @param {(sid:string)=>boolean} [deps.exempt] sessions never attributed to a plugin turn (channel conversations)
 * @param {(turn:PluginTurn)=>void} [deps.onEnd]
 * @param {(turn:PluginTurn)=>void} [deps.onWrapUp]
 */
export function createTurnTracker(deps) {
  const { now, onUsage, todayCalls, cancel } = deps
  /** @type {Map<string, PluginTurn>} by session id */
  const records = new Map()
  /** Open turn per session: number and what its admitted messages show. @type {Map<string, {turn:number, plugin:boolean, user:boolean}>} */
  const openTurns = new Map()
  /** Descendant session -> the plugin turn it belongs to. @type {Map<string, PluginTurn>} */
  const children = new Map()

  /**
   * Register a plugin turn before its message is sent.
   * @param {{sessionId:string, agent?:any, messageId?:string|null, config:PluginTurn['config'], meta?:any}} args
   * @returns {PluginTurn}
   */
  function register({ sessionId, agent = null, messageId = null, config, meta = null }) {
    /** @type {(r:unknown)=>void} */
    let resolve = () => {}
    const done = new Promise((r) => { resolve = r })
    /** @type {PluginTurn & {resolve:(r:unknown)=>void}} */
    const rec = { sessionId, agent, messageId, turn: null, startedAt: now(), meter: newTurnMeter(now()), config, meta, ended: false, endReason: null, done, lastText: '', texts: [], children: new Set(), leftInboxAt: null, resolve }
    records.set(sessionId, rec)
    return rec
  }

  /**
   * Bind a record to a turn that is already open and was not started by the
   * plugin's own message (an unattended turn, e.g. one opened by a channel
   * report or a schedule). It is treated like a plugin turn until its turn/end,
   * or until the user's own message enters it.
   * @param {{sessionId:string, agent:any, turn:number, config:PluginTurn['config'], meta?:any}} args
   * @returns {PluginTurn|null}
   */
  function adopt({ sessionId, agent, turn, config, meta = null }) {
    if (records.has(sessionId)) return null
    const rec = register({ sessionId, agent, config, meta: { ...(meta ?? {}), unattended: true } })
    rec.turn = turn
    const open = openTurns.get(sessionId)
    if (open && open.turn === turn) open.plugin = true
    return rec
  }

  /** @param {PluginTurn} rec */
  const agentOfRec = (rec) => rec.agent ?? deps.agentOf?.(rec.sessionId) ?? null

  /**
   * End a plugin turn exactly once.
   * @param {PluginTurn} rec
   * @param {unknown} reason
   */
  function finish(rec, reason) {
    if (rec.ended) return
    rec.ended = true
    rec.endReason = reason
    if (records.get(rec.sessionId) === rec) records.delete(rec.sessionId)
    // No unmetered work may outlive the plugin turn.
    for (const sid of rec.children) {
      try {
        if (!deps.isRunning || deps.isRunning(sid)) cancel(sid, 'plugin turn ended')
      } catch {
        /* ignore */
      }
    }
    try {
      deps.onEnd?.(rec)
    } catch {
      /* ignore */
    }
    /** @type {any} */ (rec).resolve(reason)
  }

  /**
   * Settle a plugin message that was never admitted: remove it from the inbox
   * if it is still there, then end the record.
   * @param {PluginTurn} rec
   * @param {string} why
   */
  function abandon(rec, why) {
    if (rec.ended || rec.turn !== null) return
    try {
      const agent = agentOfRec(rec)
      if (deps.inInbox?.(rec, agent)) deps.removeFromInbox?.(rec, agent)
    } catch {
      /* ignore */
    }
    finish(rec, { kind: 'not-admitted', why })
  }

  /**
   * Attribute a newly created session to a running plugin turn (rule in the
   * header comment). Returns the turn, or null.
   * @param {string} sid
   * @param {HeaderInfo|undefined} header
   */
  function attach(sid, header) {
    if (children.has(sid)) return children.get(sid) ?? null
    if (deps.exempt?.(sid)) return null
    if (!header || header.origin !== 'subagent' || !header.parentSession) return null
    const parent = header.parentSession
    const direct = records.get(parent)
    const rec = direct && direct.turn !== null && !direct.ended ? direct : children.get(parent)
    if (!rec || rec.ended) return null
    if (typeof header.createdAt !== 'number' || header.createdAt < rec.startedAt) return null
    children.set(sid, rec)
    rec.children.add(sid)
    return rec
  }

  /**
   * Feed one session event.
   * @param {any} session
   * @param {any} event
   */
  function onEvent(session, event) {
    const sid = session?.id
    if (!sid || !event) return
    const data = event.data ?? {}
    switch (event.type) {
      case 'turn/start':
        openTurns.set(sid, { turn: data.turn, plugin: false, user: false })
        break
      case 'user/message': {
        const open = openTurns.get(sid)
        const rec = records.get(sid)
        const isOurs = Boolean(rec && rec.turn === null && (Boolean(rec.messageId) && data.id === rec.messageId))
        if (isOurs && open) /** @type {PluginTurn} */ (rec).turn = open.turn
        if (open) {
          if (isOurs) open.plugin = true
          else if (isOwnerMessage(data)) {
            open.user = true
            // The user joined an unattended turn: it is theirs from here on.
            if (rec && rec.meta?.unattended && rec.turn === open.turn) {
              open.plugin = false
              finish(rec, { kind: 'user-joined' })
            }
          }
        }
        break
      }
      case 'assistant/message': {
        const rec = records.get(sid)
        if (rec && rec.turn !== null && data.turn === rec.turn && !rec.ended) {
          const text = textOfContent(data.message?.content)
          if (text) {
            rec.lastText = text
            rec.texts.push(text)
          }
          meter(rec, data.usage, sid, false)
          break
        }
        if (rec) break
        // A descendant created during a plugin turn (attached at creation;
        // here as a fallback for sessions created before we saw them).
        const h = session?.header
        const owner = children.get(sid) ?? attach(sid, h ? { parentSession: h.parentSession ?? null, origin: h.origin ?? null, createdAt: h.createdAt ?? null } : undefined)
        if (!owner) break
        if (owner.ended) {
          // It called the model after the plugin turn ended: count it, stop it.
          onUsage(usageDelta(data.usage))
          cancel(sid, 'plugin turn ended')
        } else meter(owner, data.usage, sid, true)
        break
      }
      case 'turn/end': {
        const open = openTurns.get(sid)
        if (open && open.turn === data.turn) openTurns.delete(sid)
        const rec = records.get(sid)
        if (!rec) break
        if (rec.turn !== null && data.turn === rec.turn) finish(rec, data.reason ?? null)
        // A turn ended without admitting the plugin's message and the message
        // is no longer queued (claimed and rejected, or removed): it will not run.
        // Still queued (it waits behind that turn): keep waiting.
        else if (rec.turn === null) {
          let queued = null
          try {
            queued = deps.inInbox ? deps.inInbox(rec, agentOfRec(rec)) : null
          } catch {
            queued = null
          }
          if (queued !== true) abandon(rec, `turn ${data.turn} ended without admitting the plugin message`)
        }
        break
      }
      default:
        break
    }
  }

  /** @param {PluginTurn} rec @param {unknown} usage @param {string} sid @param {boolean} child */
  function meter(rec, usage, sid, child) {
    const res = meterAssistantMessage(rec.meter, { usage, now: now(), dailyCallsBefore: todayCalls(), config: rec.config })
    rec.meter = res.meter
    onUsage(res.delta)
    if (res.cancel) {
      cancel(rec.sessionId, 'runaway guard')
      if (child) cancel(sid, 'runaway guard')
    } else if (res.wrapUp) deps.onWrapUp?.(rec)
  }

  return {
    register,
    adopt,
    onEvent,
    attach,
    abandon,
    /**
     * Periodic checks: the time guard of bound turns, and settling of
     * messages that left the inbox of an idle agent without being admitted.
     */
    tick() {
      const t = now()
      for (const rec of [...records.values()]) {
        if (rec.ended) continue
        if (rec.turn !== null) {
          const r = meterTick(rec.meter, t, rec.config)
          rec.meter = r.meter
          if (r.cancel) cancel(rec.sessionId, 'runaway guard (time)')
          continue
        }
        const agent = agentOfRec(rec)
        // A subagent may still be resuming (no live agent yet): only the wait limit applies.
        if (!agent) {
          rec.leftInboxAt = null
          continue
        }
        const queued = deps.inInbox ? deps.inInbox(rec, agent) : null
        const idle = agent.status === 'idle' && !openTurns.has(rec.sessionId)
        if (queued === false && idle) {
          rec.leftInboxAt ??= t
          if (t - rec.leftInboxAt >= ADMIT_GRACE_MS) abandon(rec, 'the message left the inbox without being run')
        } else rec.leftInboxAt = null
      }
    },
    /** The plugin turn registered for a session (bound or not), if any. @param {string} sid */
    record: (sid) => records.get(sid),
    /** True when a plugin turn is registered or a turn is open in the session. @param {string} sid */
    busy: (sid) => records.has(sid) || openTurns.has(sid),
    /**
     * The open turn of a session and who started it: 'plugin' when it admitted
     * the plugin's message, else 'user' when it admitted a message the user
     * sent personally, else 'other'.
     * @param {string} sid
     */
    openTurn(sid) {
      const o = openTurns.get(sid)
      if (!o) return null
      return { turn: o.turn, origin: /** @type {'plugin'|'user'|'other'} */ (o.plugin ? 'plugin' : o.user ? 'user' : 'other') }
    },
    /**
     * Record an open turn the tracker did not see start (reconstructed from
     * the session log after a reload). Ignored when a turn is already known.
     * @param {string} sid
     * @param {{turn:number, user:boolean}} t
     */
    seedOpenTurn(sid, t) {
      if (!openTurns.has(sid)) openTurns.set(sid, { turn: t.turn, plugin: false, user: t.user })
    },
    /** The plugin turn that is the session's open turn right now, or null. @param {string} sid */
    activePluginTurn(sid) {
      const rec = records.get(sid)
      const open = openTurns.get(sid)
      return rec && open && rec.turn === open.turn ? rec : null
    },
    /** Withdraw a registration whose message was never sent. @param {PluginTurn} rec */
    withdraw(rec) {
      if (records.get(rec.sessionId) === rec && rec.turn === null) records.delete(rec.sessionId)
    },
    finish,
    /** Forget a disposed session. @param {string} sid */
    forgetSession(sid) {
      openTurns.delete(sid)
      const owner = children.get(sid)
      if (owner && owner.ended) children.delete(sid)
    },
    all: () => [...records.values()],
  }
}

/**
 * Header index that also answers for cold sessions, from the persistence
 * listing (`sessionPersistence.list()` returns `{header}` rows). Cached;
 * refreshed in the background at most every `ttlMs` when asked for an id it
 * does not know.
 * @param {{live:(sid:string)=>HeaderInfo|undefined, list:()=>Promise<{header?:any}[]>|undefined, now:()=>number, ttlMs?:number}} deps
 */
export function createHeaderIndex({ live, list, now, ttlMs = 30_000 }) {
  /** @type {Map<string, HeaderInfo>} */
  let persisted = new Map()
  let loadedAt = -Infinity
  /** @type {Promise<void>|null} */
  let loading = null
  const refresh = () => {
    if (loading || now() - loadedAt < ttlMs) return loading
    loading = Promise.resolve()
      .then(() => list())
      .then((rows) => {
        const next = new Map()
        for (const r of rows ?? []) {
          const h = r?.header
          if (h && typeof h.id === 'string') next.set(h.id, { parentSession: h.parentSession ?? null, origin: h.origin ?? null, createdAt: typeof h.createdAt === 'number' ? h.createdAt : null })
        }
        persisted = next
        loadedAt = now()
      })
      .catch(() => {
        loadedAt = now()
      })
      .finally(() => {
        loading = null
      })
    return loading
  }
  return {
    /** @param {string} sid @returns {HeaderInfo|undefined} */
    get(sid) {
      const l = live(sid)
      if (l) return l
      const p = persisted.get(sid)
      if (!p) void refresh()
      return p
    },
    /** Await a fresh listing (used before slow paths such as arming). */
    async ensure() {
      loadedAt = -Infinity
      await refresh()
    },
    refresh,
  }
}
