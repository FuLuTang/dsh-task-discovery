// Persistence layer. One in-memory copy is authoritative for reads; every
// transaction is serialized, written through the backend first and only then
// applied to memory, so a failed write leaves memory unchanged.
//
// Backends implement StoreBackend. Two exist: memory (tests) and JSON files.
// A DSH storageDomain backend can be added later by implementing the same
// interface (load / commit / close); nothing above this file depends on files.

import * as fsp from 'node:fs/promises'
import { join } from 'node:path'
import { deepClone, deepFreeze, isPlainObject, randomString, stableStringify } from './core/util.js'
import { emptyLists, repairLists, addToList, GLOBAL_SCOPE } from './core/lists.js'
import { normalizeConfig } from './core/config-schema.js'
import { LEAD_STATUSES } from './core/leads.js'
import { normalizeDownReason, tombstonesBefore, KIND_STATS_DAYS, hasOpenedLink } from './core/events.js'

/** @template {{downReason?:string}} T @param {T} row */
function readDownReason(row) {
  if (!row?.downReason) return row
  const downReason = normalizeDownReason(row.downReason)
  return downReason === row.downReason ? row : { ...row, downReason }
}

/** @typedef {import('./core/types.js').TdState} TdState */
/** @typedef {import('./core/types.js').TdEvent} TdEvent */
/** @typedef {import('./core/types.js').TdChannel} TdChannel */
/** @typedef {import('./core/types.js').TdLead} TdLead */
/** @typedef {import('./core/types.js').TdGap} TdGap */
/** @typedef {import('./core/types.js').TdLogEntry} TdLogEntry */

export const STORE_FORMAT = 'dsh-task-discovery-store'
export const STORE_VERSION = 1
export const DEFAULT_LOG_CAP = 2000

export class StoreError extends Error {
  /** @param {'store-failed'|'write-failed'|'closed'} code @param {string} message @param {unknown} [cause] */
  constructor(code, message, cause) {
    super(message, cause === undefined ? undefined : { cause })
    this.name = 'StoreError'
    this.code = code
  }
}

/** @returns {TdState} */
export function defaultState() {
  return {
    lists: emptyLists(),
    notes: '',
    mainSessionId: null,
    mainWorkspaceId: null,
    lastScriptRoundAt: null,
    lastDiscoveryAt: null,
    firstDiscoveryDone: false,
    kickoffPending: null,
    mainLastWakeAt: null,
    mainLastActivityAt: null,
    mainLastCompactedAt: null,
    lastCompaction: null,
    extraCompactionDay: null,
    feedbackQueue: [],
    feedbackDropped: 0,
    pendingRelays: [],
    pendingRelaysDropped: 0,
    cliRules: [],
    cliBuiltinSeen: [],
    usage: {},
    reviewAts: [],
    openingReviewOwed: false,
    rev: 0,
  }
}

/**
 * Fill missing state keys with defaults (forward compatibility); unknown keys are kept.
 * @param {unknown} raw
 * @returns {TdState}
 */
export function normalizeState(raw) {
  const base = defaultState()
  if (!isPlainObject(raw)) return base
  /** @type {any} */
  const out = { ...base, ...raw }
  if (!isPlainObject(out.lists)) out.lists = emptyLists()
  out.feedbackQueue = Array.isArray(out.feedbackQueue) ? out.feedbackQueue.map(readDownReason) : []
  if (!isPlainObject(out.usage)) out.usage = {}
  if (!Array.isArray(out.reviewAts)) out.reviewAts = []
  if (typeof out.rev !== 'number' || !Number.isFinite(out.rev)) out.rev = 0
  return out
}

/**
 * @typedef {object} LoadedData
 * @property {unknown} state
 * @property {unknown} config
 * @property {TdChannel[]} channels
 * @property {TdEvent[]} events
 * @property {TdLead[]} leads
 * @property {TdGap[]} gaps
 * @property {TdLogEntry[]} log  oldest first, at most the newest `logCap`
 * @property {number} logTotal
 * @property {{file:string, message:string}[]} problems  non-empty means "do not write"
 */

/**
 * @typedef {object} CommitChanges
 * @property {boolean} stateChanged
 * @property {TdState} state
 * @property {boolean} configChanged
 * @property {Record<string, unknown>} config
 * @property {string[]} eventsPut
 * @property {string[]} eventsDeleted
 * @property {string[]} channelsPut
 * @property {string[]} channelsDeleted
 * @property {boolean} leadsChanged
 * @property {TdLead[]} leads  the whole pool
 * @property {boolean} gapsChanged
 * @property {TdGap[]} gaps the whole gap pool
 * @property {TdLogEntry[]} log
 */

/**
 * @typedef {object} CommitView  post-commit lookup used by bucketed backends
 * @property {(id:string)=>TdEvent|undefined} getEvent
 * @property {(id:string)=>TdChannel|undefined} getChannel
 */

/**
 * @typedef {object} StoreBackend
 * @property {string} kind
 * @property {(opts:{logCap:number})=>Promise<LoadedData>} load
 * @property {(changes:CommitChanges, view:CommitView)=>Promise<void>} commit
 * @property {()=>Promise<void>} [close]
 */

/**
 * @typedef {object} StoreChange
 * @property {number} rev
 * @property {boolean} revChanged
 * @property {boolean} state
 * @property {boolean} config
 * @property {string[]} events
 * @property {Map<string,TdEvent>} [closed] ephemeral close facts for subscribers, never stored
 * @property {string[]} channels
 * @property {boolean} gaps
 * @property {string[]} leads  ids of leads added, changed or cut (the lead pool is not shown anywhere, so it never bumps rev)
 * @property {number} log
 */

/**
 * Mutable view handed to a transaction body. Reads see the transaction's own
 * writes. Objects from get*() are private copies: change them, then put*().
 */
class Transaction {
  /** @param {StoreImpl} store @param {number} now */
  constructor(store, now) {
    this.now = now
    /** @private */ this._store = store
    /** @private @type {TdState|null} */ this._state = null
    /** @private @type {Record<string,unknown>|null} */ this._config = null
    /** @private @type {Map<string, TdEvent|null>} */ this._events = new Map()
    /** @private @type {Map<string, TdChannel|null>} */ this._channels = new Map()
    /** @private @type {TdLead[]|null} */ this._leads = null
    /** @private @type {TdGap[]|null} */ this._gaps = null
    /** @private @type {TdLogEntry[]} */ this._log = []
    /** @private */ this._bump = false
  }

  /** Mutable draft of the singleton state. @returns {TdState} */
  get state() {
    if (!this._state) this._state = deepClone(this._store._state)
    return this._state
  }

  /** Raw stored config values (copy). */
  getConfig() {
    return deepClone(this._config ?? this._store._config)
  }

  /** @param {Record<string, unknown>} config */
  setConfig(config) {
    this._config = deepClone(config)
  }

  /** @param {string} id @returns {TdEvent|undefined} */
  getEvent(id) {
    if (this._events.has(id)) return deepClone(this._events.get(id) ?? undefined)
    const ev = this._store._events.get(id)
    return ev ? deepClone(ev) : undefined
  }

  /** Current events (read-only objects; copy before changing). @returns {TdEvent[]} */
  events() {
    /** @type {TdEvent[]} */
    const out = []
    for (const [id, ev] of this._store._events) if (!this._events.has(id)) out.push(ev)
    for (const ev of this._events.values()) if (ev) out.push(ev)
    return out
  }

  /** @param {TdEvent} event */
  putEvent(event) {
    if (!event || typeof event.id !== 'string') throw new TypeError('putEvent: event.id required')
    this._events.set(event.id, deepClone(event))
  }

  /** @param {string} id */
  deleteEvent(id) {
    this._events.set(id, null)
  }

  /** @param {number} before */
  purgeTombstones(before) {
    const ids = tombstonesBefore(this.events(), before)
    for (const id of ids) this.deleteEvent(id)
    return ids
  }

  /** @param {string} id @returns {TdChannel|undefined} */
  getChannel(id) {
    if (this._channels.has(id)) return deepClone(this._channels.get(id) ?? undefined)
    const ch = this._store._channels.get(id)
    return ch ? deepClone(ch) : undefined
  }

  /** @returns {TdChannel[]} read-only objects */
  channels() {
    /** @type {TdChannel[]} */
    const out = []
    for (const [id, ch] of this._store._channels) if (!this._channels.has(id)) out.push(ch)
    for (const ch of this._channels.values()) if (ch) out.push(ch)
    return out
  }

  /** @param {TdChannel} channel */
  putChannel(channel) {
    if (!channel || typeof channel.id !== 'string') throw new TypeError('putChannel: channel.id required')
    this._channels.set(channel.id, deepClone(channel))
  }

  /** @param {string} id */
  deleteChannel(id) {
    this._channels.set(id, null)
  }

  /** The whole lead pool, oldest first (read-only objects; copy before changing). @returns {readonly TdLead[]} */
  leads() {
    return this._leads ?? this._store._leads
  }

  /** @param {string} id @returns {TdLead|undefined} */
  getLead(id) {
    const lead = this.leads().find((l) => l.id === id)
    return lead ? deepClone(lead) : undefined
  }

  /** Replace the whole lead pool. @param {readonly TdLead[]} leads */
  setLeads(leads) {
    this._leads = deepClone([...leads])
  }

  /** The whole gap pool (read-only objects; copy before changing). @returns {readonly TdGap[]} */
  gaps() {
    return this._gaps ?? this._store._gaps
  }

  /** @param {string} id @returns {TdGap|undefined} */
  getGap(id) {
    const gap = this.gaps().find((g) => g.id === id)
    return gap ? deepClone(gap) : undefined
  }

  /** @param {TdGap} gap */
  putGap(gap) {
    const gaps = [...this.gaps()]
    const index = gaps.findIndex((g) => g.id === gap.id)
    if (index < 0) gaps.push(deepClone(gap))
    else gaps[index] = deepClone(gap)
    this._gaps = gaps
  }

  /**
   * Append a change-log entry.
   * @param {Partial<TdLogEntry> & Pick<TdLogEntry,'target'|'targetId'|'action'>} entry
   */
  log(entry) {
    this._log.push({
      at: entry.at ?? this.now,
      actor: entry.actor ?? 'system',
      turnSource: entry.turnSource ?? null,
      target: entry.target,
      targetId: entry.targetId,
      action: entry.action,
      summary: entry.summary ?? '',
      ...(entry.compaction && { compaction: entry.compaction }),
    })
  }

  /** Force a rev bump even if nothing display-relevant changed. */
  bumpRev() {
    this._bump = true
  }
}

class StoreImpl {
  /** @param {{backend:StoreBackend, now?:()=>number, logCap?:number}} opts */
  constructor({ backend, now = Date.now, logCap = DEFAULT_LOG_CAP }) {
    this.backend = backend
    this.now = now
    this.logCap = logCap
    /** @type {TdState} */ this._state = deepFreeze(defaultState())
    /** @type {Record<string, unknown>} */ this._config = deepFreeze({})
    /** @type {Map<string, TdEvent>} */ this._events = new Map()
    this.nextPurge = 0
    /** @type {Map<string, TdChannel>} */ this._channels = new Map()
    /** @type {readonly TdLead[]} */ this._leads = deepFreeze([])
    /** @type {readonly TdGap[]} */ this._gaps = deepFreeze([])
    /** @type {TdLogEntry[]} */ this._log = []
    this._logTotal = 0
    /** @type {{code:'store-failed', message:string}|null} */ this.failure = null
    this.loaded = false
    this.closed = false
    /** True once close() started: new transactions are refused. */
    this.closing = false
    /** @type {Promise<unknown>} */ this._tail = Promise.resolve()
    /** @type {Set<(c:StoreChange)=>void>} */ this._listeners = new Set()
  }

  /** Load from the backend. Never throws; failures set `failure` (read-only mode). */
  async load() {
    /** @type {LoadedData} */
    let data
    try {
      data = await this.backend.load({ logCap: this.logCap })
    } catch (err) {
      this.markFailed(`Storage could not be loaded: ${/** @type {Error} */ (err)?.message ?? err}`)
      this.loaded = true
      return
    }
    for (const ev of data.events) this._events.set(ev.id, deepFreeze(readDownReason(ev)))
    for (const ch of data.channels) this._channels.set(ch.id, deepFreeze(ch))
    this._leads = deepFreeze([...data.leads])
    this._gaps = deepFreeze([...(data.gaps ?? [])])
    this._config = deepFreeze(isPlainObject(data.config) ? data.config : {})
    const state = normalizeState(data.state)
    state.lastUserSeenAt ??= this.now()
    state.paceRates ??= { at: this.now(), channels: {} }
    if (data.config?.investigationsPerDay === 0) {
      state.catchUp = null
      state.awayReports = []
    }
    // A crash between writing events and state can leave active events in no list: they rejoin the global list while it has room.
    const repaired = repairLists(state.lists, this._events)
    let lists = repaired.lists
    const { listCap } = normalizeConfig(this._config).config
    for (const id of repaired.unlisted) {
      const res = addToList(lists, GLOBAL_SCOPE, id, { listCap })
      if (res.ok) lists = res.lists
    }
    state.lists = lists
    this._state = deepFreeze(state)
    this._log = data.log.slice(-this.logCap)
    this._logTotal = data.logTotal
    if (data.problems.length) {
      this.markFailed(`Corrupt or unreadable store files (kept on disk): ${data.problems.map((p) => `${p.file}: ${p.message}`).join('; ')}`)
    }
    this.loaded = true
    if (!this.failure && this._events.size) await this.transact(() => {})
  }

  /** Enter read-only failed mode. @param {string} message */
  markFailed(message) {
    this.failure = { code: 'store-failed', message }
  }

  getState() {
    return this._state
  }

  /** Raw stored config values (frozen). */
  getConfigRaw() {
    return this._config
  }

  /** @param {string} id */
  getEvent(id) {
    return this._events.get(id)
  }

  /** Frozen events map; do not mutate. */
  eventsMap() {
    return /** @type {ReadonlyMap<string, TdEvent>} */ (this._events)
  }

  /** @returns {TdEvent[]} */
  listEvents() {
    return [...this._events.values()]
  }

  /** @param {string} id */
  getChannel(id) {
    return this._channels.get(id)
  }

  /** Lead pool, oldest first. @returns {TdLead[]} */
  listLeads() {
    return [...this._leads]
  }

  /** @param {string} id */
  getLead(id) {
    return this._leads.find((l) => l.id === id)
  }

  /** Gap records. @returns {TdGap[]} */
  listGaps() {
    return [...this._gaps]
  }

  /** @param {string} id */
  getGap(id) {
    return this._gaps.find((g) => g.id === id)
  }

  /** @returns {TdChannel[]} */
  listChannels() {
    return [...this._channels.values()]
  }

  /**
   * Change log, newest first. `total` counts every entry ever written; only
   * the newest `logCap` are paged.
   * @param {{offset?:number, limit?:number}} [opts]
   */
  listLog({ offset = 0, limit = 50 } = {}) {
    const newestFirst = [...this._log].reverse()
    return { total: this._logTotal, items: newestFirst.slice(offset, offset + limit) }
  }

  /** @param {(c:StoreChange)=>void} fn @returns {()=>void} */
  subscribe(fn) {
    this._listeners.add(fn)
    return () => this._listeners.delete(fn)
  }

  /**
   * Run a serialized transaction. The body may be async; throwing aborts
   * without changes. Display-relevant changes bump state.rev automatically,
   * unless `silent` is set (bookkeeping such as display facts): then rev is
   * not bumped and subscribers see revChanged=false.
   * @template T
   * @param {(tx:Transaction)=>T|Promise<T>} body
   * @param {{now?:number, silent?:boolean}} [opts]
   * @returns {Promise<T>}
   */
  transact(body, opts = {}) {
    // Refused as soon as close() starts: nothing may be written after it.
    if (this.closing) return Promise.reject(new StoreError('closed', 'Store is closed'))
    const run = () => this._run(body, opts)
    const p = this._tail.then(run, run)
    this._tail = p.catch(() => {})
    return p
  }

  /**
   * @template T
   * @param {(tx:Transaction)=>T|Promise<T>} body
   * @param {{now?:number, silent?:boolean}} opts
   * @returns {Promise<T>}
   */
  async _run(body, opts) {
    if (this.closed) throw new StoreError('closed', 'Store is closed')
    if (this.failure) throw new StoreError('store-failed', this.failure.message)
    const tx = new Transaction(this, opts.now ?? this.now())
    const result = await body(tx)

    // Untouched closures have no feedback value. Keep user actions for two weeks
    // for statistics and late reasons, not as permanent recommendation history.
    const retention = KIND_STATS_DAYS * 86_400_000
    const sweep = tx.now >= this.nextPurge
    const closed = new Map()
    let nextPurge = sweep ? Infinity : this.nextPurge
    let expired = false
    for (const e of sweep ? tx.events() : tx._events.values()) {
      if (!e || e.status === 'active') continue
      if (e.status === 'invalid' && e.statusReason !== 'closed-by-user' && !hasOpenedLink(e)) {
        if (this._events.get(e.id)?.status === 'active') closed.set(e.id, e)
        tx.deleteEvent(e.id)
      } else if ((e.statusAt ?? 0) + retention <= tx.now) expired = true
      else nextPurge = Math.min(nextPurge, (e.statusAt ?? 0) + retention)
    }
    if (expired) tx.purgeTombstones(tx.now - retention + 1)

    /** @type {string[]} */
    const eventsPut = []
    /** @type {string[]} */
    const eventsDeleted = []
    for (const [id, ev] of tx._events) {
      const base = this._events.get(id)
      if (ev === null) {
        if (base) eventsDeleted.push(id)
      } else if (!base || stableStringify(base) !== stableStringify(ev)) eventsPut.push(id)
    }
    /** @type {string[]} */
    const channelsPut = []
    /** @type {string[]} */
    const channelsDeleted = []
    for (const [id, ch] of tx._channels) {
      const base = this._channels.get(id)
      if (ch === null) {
        if (base) channelsDeleted.push(id)
      } else if (!base || stableStringify(base) !== stableStringify(ch)) channelsPut.push(id)
    }
    if (tx._events.size > eventsPut.length) {
      tx.state.feedbackQueue = tx.state.feedbackQueue.filter(f => tx._events.get(f.eventId) !== null)
    }
    const leadsChanged = tx._leads !== null && stableStringify(tx._leads) !== stableStringify(this._leads)
    const gapsChanged = tx._gaps !== null && stableStringify(tx._gaps) !== stableStringify(this._gaps)
    const configChanged = tx._config !== null && stableStringify(tx._config) !== stableStringify(this._config)
    let nextState = tx._state ?? this._state
    let stateChanged = tx._state !== null && stableStringify(tx._state) !== stableStringify(this._state)
    const listsChanged = stateChanged && stableStringify(nextState.lists) !== stableStringify(this._state.lists)
    const revChanged = tx._bump || (!opts.silent && (listsChanged || configChanged || eventsPut.length > 0 || eventsDeleted.length > 0 || channelsPut.length > 0 || channelsDeleted.length > 0))
    if (revChanged) {
      nextState = { ...(tx._state ?? deepClone(this._state)), rev: this._state.rev + 1 }
      stateChanged = true
    }
    const nothing = !stateChanged && !configChanged && !leadsChanged && !gapsChanged && !eventsPut.length && !eventsDeleted.length && !channelsPut.length && !channelsDeleted.length && !tx._log.length
    if (nothing) { this.nextPurge = nextPurge; return result }

    /** @type {CommitView} */
    const view = {
      getEvent: (id) => (tx._events.has(id) ? tx._events.get(id) ?? undefined : this._events.get(id)),
      getChannel: (id) => (tx._channels.has(id) ? tx._channels.get(id) ?? undefined : this._channels.get(id)),
    }
    try {
      await this.backend.commit(
        {
          stateChanged,
          state: nextState,
          configChanged,
          config: tx._config ?? this._config,
          eventsPut,
          eventsDeleted,
          channelsPut,
          channelsDeleted,
          leadsChanged,
          leads: tx._leads ?? [...this._leads],
          gapsChanged,
          gaps: tx._gaps ?? [...this._gaps],
          log: tx._log,
        },
        view,
      )
    } catch (err) {
      throw new StoreError('write-failed', `Store write failed: ${/** @type {Error} */ (err)?.message ?? err}`, err)
    }

    for (const id of eventsPut) this._events.set(id, deepFreeze(/** @type {TdEvent} */ (tx._events.get(id))))
    this.nextPurge = nextPurge
    for (const id of eventsDeleted) this._events.delete(id)
    for (const id of channelsPut) this._channels.set(id, deepFreeze(/** @type {TdChannel} */ (tx._channels.get(id))))
    for (const id of channelsDeleted) this._channels.delete(id)
    /** @type {string[]} */
    const leadIds = []
    if (leadsChanged) {
      const before = new Map(this._leads.map((l) => [l.id, stableStringify(l)]))
      const after = new Map(/** @type {TdLead[]} */ (tx._leads).map((l) => [l.id, stableStringify(l)]))
      for (const [id, text] of after) if (before.get(id) !== text) leadIds.push(id)
      for (const id of before.keys()) if (!after.has(id)) leadIds.push(id)
      this._leads = deepFreeze(/** @type {TdLead[]} */ (tx._leads))
    }
    if (gapsChanged) this._gaps = deepFreeze(/** @type {TdGap[]} */ (tx._gaps))
    if (configChanged) this._config = deepFreeze(/** @type {Record<string,unknown>} */ (tx._config))
    if (stateChanged) this._state = deepFreeze(nextState)
    if (tx._log.length) {
      this._log.push(...tx._log.map((e) => deepFreeze(e)))
      if (this._log.length > this.logCap) this._log.splice(0, this._log.length - this.logCap)
      this._logTotal += tx._log.length
    }

    /** @type {StoreChange} */
    const change = {
      rev: this._state.rev,
      revChanged,
      state: stateChanged,
      config: configChanged,
      events: [...eventsPut, ...eventsDeleted],
      ...(closed.size ? { closed } : {}),
      channels: [...channelsPut, ...channelsDeleted],
      gaps: gapsChanged,
      leads: leadIds,
      log: tx._log.length,
    }
    for (const fn of this._listeners) {
      try {
        fn(change)
      } catch {
        /* listener errors never affect the commit */
      }
    }
    return result
  }

  /** Wait for queued transactions, then close the backend. */
  async close() {
    if (this.closed) return
    // New transactions are refused from here on; the queued ones finish first.
    this.closing = true
    await this._tail.catch(() => {})
    this.closed = true
    this._listeners.clear()
    await this.backend.close?.()
  }
}

/**
 * @param {{backend:StoreBackend, now?:()=>number, logCap?:number}} opts
 */
export function createStore(opts) {
  return new StoreImpl(opts)
}

/** @typedef {StoreImpl} Store */
/** @typedef {Transaction} StoreTransaction */

// ---------------------------------------------------------------------------
// Memory backend (tests, and placeholder when the real store cannot open).

/**
 * @param {{state?:unknown, config?:unknown, channels?:TdChannel[], events?:TdEvent[], leads?:TdLead[], gaps?:TdGap[], log?:TdLogEntry[]}} [initial]
 */
export function createMemoryBackend(initial = {}) {
  const data = {
    state: deepClone(initial.state),
    config: deepClone(initial.config),
    /** @type {Map<string,TdChannel>} */ channels: new Map((initial.channels ?? []).map((c) => [c.id, deepClone(c)])),
    /** @type {Map<string,TdEvent>} */ events: new Map((initial.events ?? []).map((e) => [e.id, deepClone(e)])),
    /** @type {TdLead[]} */ leads: deepClone(initial.leads ?? []),
    /** @type {TdGap[]} */ gaps: deepClone(initial.gaps ?? []),
    /** @type {TdLogEntry[]} */ log: deepClone(initial.log ?? []),
  }
  return {
    kind: 'memory',
    data,
    /** Number of upcoming commits that should fail (test hook). */
    failCommits: 0,
    commits: 0,
    /** @param {{logCap:number}} opts @returns {Promise<LoadedData>} */
    async load({ logCap }) {
      return {
        state: deepClone(data.state),
        config: deepClone(data.config),
        channels: [...data.channels.values()].map(deepClone),
        events: [...data.events.values()].map(deepClone),
        leads: deepClone(data.leads),
        gaps: deepClone(data.gaps),
        log: deepClone(data.log.slice(-logCap)),
        logTotal: data.log.length,
        problems: [],
      }
    },
    /** @param {CommitChanges} c @param {CommitView} view */
    async commit(c, view) {
      if (this.failCommits > 0) {
        this.failCommits--
        throw new Error('simulated commit failure')
      }
      this.commits++
      if (c.stateChanged) data.state = deepClone(c.state)
      if (c.configChanged) data.config = deepClone(c.config)
      for (const id of c.eventsPut) data.events.set(id, deepClone(/** @type {TdEvent} */ (view.getEvent(id))))
      for (const id of c.eventsDeleted) data.events.delete(id)
      for (const id of c.channelsPut) data.channels.set(id, deepClone(/** @type {TdChannel} */ (view.getChannel(id))))
      for (const id of c.channelsDeleted) data.channels.delete(id)
      if (c.leadsChanged) data.leads = deepClone(c.leads)
      if (c.gapsChanged) data.gaps = deepClone(c.gaps)
      data.log.push(...deepClone(c.log))
    },
    async close() {},
  }
}

// ---------------------------------------------------------------------------
// JSON file backend.
//
// Layout under `dir`:
//   meta.json                 {format, version}
//   state.json                TdState
//   config.json               raw config values
//   channels/<id>.json        one file per channel
//   leads.json                the whole lead pool (array); absent = empty pool
//   gaps.json                 the whole gap pool (array); absent = empty pool
//   events/<YYYY-MM>.json     events bucketed by createdAt month (UTC); a change
//                             rewrites only its bucket, so old tombstones are
//                             not rewritten when recent events change
//   log/<YYYY-MM>.jsonl       append-only change log
// Every JSON file is written atomically (temp file + fsync + rename).

const SAFE_NAME_RE = /^[A-Za-z0-9_.-]{1,128}$/
const EVENT_STATUSES = new Set(['active', 'skipped', 'clicked', 'invalid'])
const LEAD_STATUS_SET = new Set(LEAD_STATUSES)

/** @param {string} id */
const fileNameFor = (id) => (SAFE_NAME_RE.test(id) && !id.startsWith('.') ? id : `~${encodeURIComponent(id).replace(/\./g, '%2E')}`)
/** @param {string} name */
const idFromFileName = (name) => (name.startsWith('~') ? decodeURIComponent(name.slice(1)) : name)

/** @param {number} ms */
export function monthBucket(ms) {
  return typeof ms === 'number' && Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 7) : 'misc'
}

/**
 * rename with a few retries on EPERM / EBUSY / EACCES (Windows: a reader or
 * antivirus briefly holds the target).
 * @param {typeof fsp} fs
 * @param {string} from
 * @param {string} to
 * @param {number} [attempts]
 */
export async function renameWithRetry(fs, from, to, attempts = 5) {
  for (let i = 0; ; i++) {
    try {
      await fs.rename(from, to)
      return
    } catch (err) {
      const code = /** @type {NodeJS.ErrnoException} */ (err).code
      if (i >= attempts - 1 || !(code === 'EPERM' || code === 'EBUSY' || code === 'EACCES')) throw err
      await new Promise((r) => setTimeout(r, 50 * 2 ** i))
    }
  }
}

/**
 * Write a file atomically.
 * @param {string} file
 * @param {string} text
 * @param {typeof fsp} fs
 */
export async function atomicWriteFile(file, text, fs = fsp) {
  const tmp = `${file}.tmp-${process.pid}-${randomString(6)}`
  try {
    const fh = await fs.open(tmp, 'w')
    try {
      await fh.writeFile(text, 'utf8')
      await fh.sync()
    } finally {
      await fh.close()
    }
    await renameWithRetry(fs, tmp, file)
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => {})
    throw err
  }
}

/**
 * @param {{dir:string, fs?:typeof fsp, now?:()=>number}} opts
 * @returns {StoreBackend & {dir:string}}
 */
export function createJsonFileBackend({ dir, fs = fsp, now = Date.now }) {
  /** @type {Map<string, Set<string>>} */
  const buckets = new Map()
  /** @type {Map<string, string>} */
  const bucketOf = new Map()
  const paths = {
    meta: join(dir, 'meta.json'),
    state: join(dir, 'state.json'),
    config: join(dir, 'config.json'),
    channels: join(dir, 'channels'),
    leads: join(dir, 'leads.json'),
    gaps: join(dir, 'gaps.json'),
    events: join(dir, 'events'),
    log: join(dir, 'log'),
  }

  /** @param {string} file @returns {Promise<string|null>} */
  async function readText(file) {
    try {
      return await fs.readFile(file, 'utf8')
    } catch (err) {
      if (/** @type {NodeJS.ErrnoException} */ (err).code === 'ENOENT') return null
      throw err
    }
  }

  /** Copy a bad file aside so it survives any later repair. @param {string} file */
  async function preserve(file) {
    await fs.copyFile(file, `${file}.corrupt-${now()}`).catch(() => {})
  }

  /** @param {string} d */
  async function listDir(d) {
    try {
      return await fs.readdir(d)
    } catch (err) {
      if (/** @type {NodeJS.ErrnoException} */ (err).code === 'ENOENT') return []
      throw err
    }
  }

  /** Remove stale temp files from interrupted writes. @param {string} d */
  async function cleanTemps(d) {
    for (const name of await listDir(d)) if (name.includes('.tmp-')) await fs.rm(join(d, name), { force: true }).catch(() => {})
  }

  /** @param {string} id @param {string} bucket */
  function index(id, bucket) {
    bucketOf.set(id, bucket)
    let set = buckets.get(bucket)
    if (!set) buckets.set(bucket, (set = new Set()))
    set.add(id)
  }

  return {
    kind: 'json-file',
    dir,
    async load({ logCap }) {
      /** @type {{file:string, message:string}[]} */
      const problems = []
      await fs.mkdir(dir, { recursive: true })
      for (const d of [paths.channels, paths.events, paths.log]) await fs.mkdir(d, { recursive: true })
      for (const d of [dir, paths.channels, paths.events]) await cleanTemps(d)

      /**
       * @param {string} file
       * @param {(v:unknown)=>string|null} check returns an error message or null
       */
      const readJson = async (file, check) => {
        const text = await readText(file)
        if (text === null) return undefined
        try {
          const value = JSON.parse(text)
          const msg = check(value)
          if (msg) throw new Error(msg)
          return value
        } catch (err) {
          problems.push({ file, message: /** @type {Error} */ (err).message })
          await preserve(file)
          return undefined
        }
      }

      const meta = await readJson(paths.meta, (v) => (isPlainObject(v) && v.format === STORE_FORMAT && typeof v.version === 'number' ? null : 'not a store meta file'))
      if (meta && meta.version > STORE_VERSION) {
        problems.push({ file: paths.meta, message: `data version ${meta.version} is newer than supported ${STORE_VERSION}` })
      }
      if (meta === undefined && !problems.length) {
        await atomicWriteFile(paths.meta, JSON.stringify({ format: STORE_FORMAT, version: STORE_VERSION }, null, 2), fs)
      }

      const state = await readJson(paths.state, (v) => (isPlainObject(v) ? null : 'state must be an object'))
      const config = await readJson(paths.config, (v) => (isPlainObject(v) ? null : 'config must be an object'))

      /** @type {TdChannel[]} */
      const channels = []
      for (const name of (await listDir(paths.channels)).sort()) {
        if (!name.endsWith('.json')) continue
        const file = join(paths.channels, name)
        const expectedId = idFromFileName(name.slice(0, -5))
        const ch = await readJson(file, (v) => (isPlainObject(v) && v.id === expectedId ? null : 'not a channel record'))
        if (ch) channels.push(ch)
      }

      const leads = /** @type {TdLead[]} */ (
        (await readJson(paths.leads, (v) => {
          if (!Array.isArray(v)) return 'leads must be an array'
          for (const l of v) {
            if (!isPlainObject(l) || typeof l.id !== 'string' || !LEAD_STATUS_SET.has(/** @type {any} */ (l.status))) return 'malformed lead record'
          }
          return null
        })) ?? []
      )

      const gaps = /** @type {TdGap[]} */ (
        (await readJson(paths.gaps, (v) => {
          if (!Array.isArray(v)) return 'gaps must be an array'
          for (const g of v) {
            if (!isPlainObject(g) || typeof g.id !== 'string' || typeof g.what !== 'string' || !Array.isArray(g.sightings) || !['open', 'offered', 'accepted', 'declined', 'resolved', 'dropped'].includes(g.status)) return 'malformed gap record'
          }
          return null
        })) ?? []
      )

      /** @type {TdEvent[]} */
      const events = []
      buckets.clear()
      bucketOf.clear()
      for (const name of (await listDir(paths.events)).sort()) {
        if (!name.endsWith('.json')) continue
        const file = join(paths.events, name)
        const bucket = name.slice(0, -5)
        const arr = await readJson(file, (v) => {
          if (!Array.isArray(v)) return 'event bucket must be an array'
          for (const e of v) {
            if (!isPlainObject(e) || typeof e.id !== 'string' || !EVENT_STATUSES.has(/** @type {string} */ (e.status))) return 'malformed event record'
          }
          return null
        })
        for (const ev of arr ?? []) {
          events.push(ev)
          index(ev.id, bucket)
        }
      }

      /** @type {TdLogEntry[]} */
      let log = []
      let logTotal = 0
      const logFiles = (await listDir(paths.log)).filter((n) => n.endsWith('.jsonl')).sort()
      for (const name of logFiles) {
        const text = (await readText(join(paths.log, name))) ?? ''
        for (const line of text.split('\n')) {
          if (!line.trim()) continue
          try {
            const entry = JSON.parse(line)
            if (isPlainObject(entry)) {
              logTotal++
              log.push(/** @type {TdLogEntry} */ (entry))
              if (log.length > logCap * 2) log = log.slice(-logCap)
            }
          } catch {
            // A torn last line from a crash; the log is advisory, skip it.
          }
        }
      }
      return { state, config, channels, events, leads, gaps, log: log.slice(-logCap), logTotal, problems }
    },

    async commit(c, view) {
      // Order: events, channels, leads, config, state, log. State (lists) is
      // written after events so lists never point at events missing on disk;
      // leads come after events for the same reason (lead.eventId).
      /** @type {Set<string>} */
      const dirty = new Set()
      for (const id of c.eventsDeleted) {
        const b = bucketOf.get(id)
        if (b) {
          buckets.get(b)?.delete(id)
          bucketOf.delete(id)
          dirty.add(b)
        }
      }
      for (const id of c.eventsPut) {
        const ev = /** @type {TdEvent} */ (view.getEvent(id))
        const b = bucketOf.get(id) ?? monthBucket(ev.createdAt)
        index(id, b)
        dirty.add(b)
      }
      for (const b of [...dirty].sort()) {
        const ids = [...(buckets.get(b) ?? [])].sort()
        const file = join(paths.events, `${b}.json`)
        if (!ids.length) {
          await fs.rm(file, { force: true })
          buckets.delete(b)
          continue
        }
        const records = ids.map((id) => view.getEvent(id)).filter(Boolean)
        await atomicWriteFile(file, JSON.stringify(records), fs)
      }
      for (const id of c.channelsPut) {
        await atomicWriteFile(join(paths.channels, `${fileNameFor(id)}.json`), JSON.stringify(view.getChannel(id), null, 2), fs)
      }
      for (const id of c.channelsDeleted) await fs.rm(join(paths.channels, `${fileNameFor(id)}.json`), { force: true })
      if (c.leadsChanged) await atomicWriteFile(paths.leads, JSON.stringify(c.leads), fs)
      if (c.gapsChanged) await atomicWriteFile(paths.gaps, JSON.stringify(c.gaps), fs)
      if (c.configChanged) await atomicWriteFile(paths.config, JSON.stringify(c.config, null, 2), fs)
      if (c.stateChanged) await atomicWriteFile(paths.state, JSON.stringify(c.state), fs)
      if (c.log.length) {
        /** @type {Map<string, string>} */
        const byMonth = new Map()
        for (const e of c.log) {
          const m = monthBucket(e.at)
          byMonth.set(m, (byMonth.get(m) ?? '') + JSON.stringify(e) + '\n')
        }
        for (const [m, text] of byMonth) await fs.appendFile(join(paths.log, `${m}.jsonl`), text, 'utf8')
      }
    },

    async close() {},
  }
}
