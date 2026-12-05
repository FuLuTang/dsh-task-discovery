// Built-in conversation channel: zero-model probe plus three data functions
// for session tools and the workspace index (CONTRACT section 7, PLAN
// section 8). DSH access is isolated in `dshSessionAdapter`; the rest works on
// plain data and is unit-tested with a fake adapter.

import { filterSessions, zeroCostSignals, conversationAnchorStates } from './core/conversation-filter.js'
import { CONVERSATION_CHANNEL_ID } from './core/channels.js'
import { truncateUtf8 } from './core/util.js'

/** @typedef {import('./core/types.js').TdPendingItem} TdPendingItem */
/** @typedef {import('./core/conversation-filter.js').SessionSummary} SessionSummary */
/** @typedef {import('./core/conversation-filter.js').SimpleEvent} SimpleEvent */
/** @typedef {import('./store.js').Store} Store */

/**
 * What the probe needs from DSH, as plain data.
 * @typedef {object} SessionAdapter
 * @property {() => Promise<{id:string, revision:string|null}[]>} listRevisions   sessionPersistence.list()
 * @property {(signal?:AbortSignal) => Promise<{id:string, updatedAt:number, running:boolean, blank:boolean, origin:'subagent'|'side'|null, parentSessionId:string|null, title:string|null}[]>} listSessions   sessionController.list()
 * @property {(id:string) => Promise<{type:string, time:number, data:any}[]>} readEvents   sessionQuery.readSession(id).events
 * @property {() => string[]} archivedIds   workspaceRegistry.archivedSessionIds
 * @property {() => {id:string, title:string, sessionIds:readonly string[]}[]} workspaces   workspaceRegistry.list()
 */

/** Sessions read per detect() call at most; the rest wait for the next round. */
export const MAX_READS_PER_DETECT = 20
export const QUIET_MS = 30 * 60_000
export const TAIL_MESSAGE_CHARS = 4000
export const PENDING_TEXT_BYTES = 6 * 1024

/**
 * Text of a message's content blocks (text blocks only).
 * @param {unknown} content
 */
export function textOf(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('')
}

/**
 * Raw DSH session events -> simplified events. Only human user messages
 * (source.kind 'user') count as 'user'. A turn closed after the fact as
 * 'interrupted' (crash orphan, synthesized on cold reads) stays open.
 * @param {{type:string, time:number, data:any}[]} events
 * @returns {SimpleEvent[]}
 */
export function toSimpleEvents(events) {
  /** @type {SimpleEvent[]} */
  const out = []
  for (const e of events) {
    if (e.type === 'turn/start') out.push({ type: 'turn/start', at: e.time })
    else if (e.type === 'turn/end') {
      if (e.data?.reason?.kind !== 'interrupted') out.push({ type: 'turn/end', at: e.time })
    } else if (e.type === 'user/message') {
      if (e.data?.source?.kind === 'user') out.push({ type: 'user', at: e.time, text: textOf(e.data?.content) })
    } else if (e.type === 'assistant/message') {
      const text = textOf(e.data?.message?.content)
      if (text) out.push({ type: 'assistant', at: e.time, text })
    }
  }
  return out
}

/** @param {{time:number}[]} events */
export const lastEventTime = (events) => events.reduce((m, e) => (typeof e.time === 'number' && e.time > m ? e.time : m), -Infinity)

/**
 * Last `turns` user/assistant exchanges (a turn starts at a user message).
 * @param {SimpleEvent[]} simple
 * @param {number} turns
 * @param {number} [maxChars] per message
 * @returns {{role:'user'|'assistant', at:number, text:string}[]}
 */
export function tailMessages(simple, turns, maxChars = TAIL_MESSAGE_CHARS) {
  const msgs = simple.filter((e) => e.type === 'user' || e.type === 'assistant')
  let start = msgs.length
  let seen = 0
  for (let i = msgs.length - 1; i >= 0; i--) {
    start = i
    if (msgs[i].type === 'user' && ++seen >= turns) break
  }
  return msgs.slice(start).map((m) => ({
    role: /** @type {'user'|'assistant'} */ (m.type),
    at: m.at,
    text: (m.text ?? '').length > maxChars ? `${(m.text ?? '').slice(0, maxChars)}…` : m.text ?? '',
  }))
}

/**
 * Pending text for one changed session.
 * @param {{id:string, title:string|null, workspaceTitle:string|null, lastEventAt:number, signals:{unclosedTurn:boolean, unansweredQuestion:boolean}, tail:{role:string, text:string}[]}} s
 */
export function describeSession(s) {
  const sig = [s.signals.unclosedTurn && 'a turn started but never ended', s.signals.unansweredQuestion && 'the assistant asked a question the user has not answered'].filter(Boolean)
  const lines = [
    `Session ${s.id}${s.title ? ` "${s.title}"` : ''}${s.workspaceTitle ? ` in workspace "${s.workspaceTitle}"` : ''} changed; last activity ${new Date(s.lastEventAt).toISOString()}.`,
    `Signals: ${sig.length ? sig.join('; ') : 'none'}.`,
    'Last exchange:',
    ...s.tail.map((m) => `[${m.role}] ${m.text}`),
  ]
  return truncateUtf8(lines.join('\n'), PENDING_TEXT_BYTES).text
}

/**
 * Probe watermark stored in the conversation channel's `progress`.
 * @typedef {{initializedAt:number, seen:Record<string,string|null>, lastChangedWorkspaceIds?:string[]}} ConversationProgress
 */

/**
 * Build the DSH adapter from a cordis ctx. Thin on purpose; see
 * docs/host-notes.md for every assumption.
 * @param {any} ctx
 * @returns {SessionAdapter}
 */
export function dshSessionAdapter(ctx) {
  const get = (/** @type {string} */ name) => {
    try {
      return ctx.get(name)
    } catch {
      return undefined
    }
  }
  return {
    async listRevisions() {
      const p = get('sessionPersistence')
      if (!p) return []
      const snaps = await p.list()
      return snaps.map((/** @type {any} */ s) => ({ id: String(s.header.id), revision: s.revision === undefined || s.revision === null ? null : String(s.revision) }))
    },
    async listSessions(signal) {
      const c = get('sessionController')
      if (!c) return []
      const { items } = await c.list({}, signal ?? AbortSignal.timeout(30_000))
      return items.map((/** @type {any} */ i) => ({
        id: String(i.sessionId),
        updatedAt: Number(i.updatedAt ?? 0),
        running: Boolean(i.running),
        blank: Boolean(i.blank),
        origin: i.origin ?? null,
        parentSessionId: i.parentSessionId ?? null,
        title: i.projections?.values?.title ?? null,
      }))
    },
    async readEvents(id) {
      const q = get('sessionQuery')
      if (!q) throw new Error('sessionQuery unavailable')
      const { events } = await q.readSession(id)
      return events
    },
    archivedIds() {
      return [...(get('workspaceRegistry')?.archivedSessionIds ?? [])].map(String)
    },
    workspaces() {
      const r = get('workspaceRegistry')
      if (!r) return []
      return r.list().map((/** @type {any} */ w) => ({ id: String(w.id), title: String(w.title ?? w.id), sessionIds: [...w.sessionIds].map(String) }))
    },
  }
}

/**
 * @param {object} deps
 * @param {any} [deps.ctx]
 * @param {SessionAdapter} [deps.adapter] overrides ctx (tests)
 * @param {Store} deps.store
 * @param {{get:()=>import('./core/types.js').TdConfig}} [deps.config]
 * @param {{warn?:Function}} [deps.logger]
 * @param {() => number} [deps.now]
 * @param {number} [deps.maxReads]
 * @param {() => number} [deps.quietMs] quiet time before a changed session is read (default 30 min)
 */
export function createConversationSource({ ctx, adapter, store, logger, now = Date.now, maxReads = MAX_READS_PER_DETECT, quietMs = () => QUIET_MS }) {
  const dsh = adapter ?? dshSessionAdapter(ctx)
  /** @type {Promise<TdPendingItem[]>|null} */
  let detecting = null
  /** @type {string[]} */
  let lastChanged = []

  /** Plugin-owned sessions: main + every channel session. */
  function ownSessionIds() {
    const ids = new Set()
    const main = store.getState().mainSessionId
    if (main) ids.add(main)
    for (const ch of store.listChannels()) if (ch.sessionId) ids.add(ch.sessionId)
    return ids
  }

  function excludedWorkspaceIds() {
    return Object.values(store.getState().lists.workspaces).filter((w) => w.type === 'excluded').map((w) => w.id)
  }

  function workspaceIndex() {
    const list = dsh.workspaces()
    /** @type {Map<string, {id:string, title:string}>} */
    const bySession = new Map()
    for (const w of list) for (const sid of w.sessionIds) bySession.set(sid, { id: w.id, title: w.title })
    return { list, bySession }
  }

  /**
   * Join DSH data into filter summaries. lastEventAt here is the cheap proxy
   * `updatedAt` (last human message); the real last-event time is checked
   * after reading.
   * @param {Awaited<ReturnType<SessionAdapter['listSessions']>>} sessions
   * @param {Map<string, string|null>} revisions
   * @param {Map<string, {id:string}>} bySession
   * @param {Set<string>} archived
   * @returns {SessionSummary[]}
   */
  function summaries(sessions, revisions, bySession, archived) {
    return sessions
      .filter((s) => !s.blank)
      .map((s) => ({
        id: s.id,
        origin: s.origin,
        parentSessionId: s.parentSessionId,
        workspaceId: bySession.get(s.id)?.id ?? null,
        running: s.running,
        archived: archived.has(s.id),
        lastEventAt: s.updatedAt || null,
        revision: revisions.has(s.id) ? /** @type {string|null} */ (revisions.get(s.id)) : null,
      }))
  }

  /** @param {(p:ConversationProgress)=>ConversationProgress} update */
  async function writeProgress(update) {
    await store.transact((tx) => {
      const ch = tx.getChannel(CONVERSATION_CHANNEL_ID)
      if (!ch) return
      tx.putChannel({ ...ch, progress: update(/** @type {any} */ (ch.progress) ?? null) })
    }, { silent: true })
  }

  async function runDetect() {
    const ch = store.getChannel(CONVERSATION_CHANNEL_ID)
    if (!ch || ch.deleted || !ch.enabled) return []
    const t = now()
    const [revList, sessions] = await Promise.all([dsh.listRevisions(), dsh.listSessions()])
    const revisions = new Map(revList.map((r) => [r.id, r.revision]))
    const progress = /** @type {ConversationProgress|null} */ (ch.progress ?? null)
    if (!progress || typeof progress !== 'object' || !progress.seen) {
      // First run: watermark is "now", no backfill.
      /** @type {Record<string,string|null>} */
      const seen = {}
      for (const [id, rev] of revisions) seen[id] = rev
      await writeProgress(() => ({ initializedAt: t, seen, lastChangedWorkspaceIds: [] }))
      lastChanged = []
      return []
    }
    const { bySession } = workspaceIndex()
    const archived = new Set(dsh.archivedIds())
    const sums = summaries(sessions, revisions, bySession, archived)
    // Sessions without a controller summary (e.g. no cwd) are not probed.
    const { candidates } = filterSessions({
      sessions: sums,
      ownSessionIds: ownSessionIds(),
      excludedWorkspaceIds: excludedWorkspaceIds(),
      watermark: progress.seen,
      now: t,
      quietMin: quietMs() / 60_000,
    })
    const titles = new Map(sessions.map((s) => [s.id, s.title]))
    /** @type {TdPendingItem[]} */
    const items = []
    /** @type {Record<string,string|null>} */
    const advanced = {}
    const changedWs = new Set()
    for (const s of candidates.slice(0, maxReads)) {
      let events
      try {
        events = await dsh.readEvents(s.id)
      } catch (err) {
        logger?.warn?.(`[task-discovery] reading session ${s.id} failed: ${/** @type {Error} */ (err)?.message ?? err}`)
        continue
      }
      const last = lastEventTime(events)
      // Still active (e.g. assistant or tools ran recently): look again next round.
      if (Number.isFinite(last) && t - last < quietMs()) continue
      const simple = toSimpleEvents(events)
      const signals = zeroCostSignals(simple)
      advanced[s.id] = s.revision
      if (s.workspaceId) changedWs.add(s.workspaceId)
      items.push({
        scriptId: CONVERSATION_CHANNEL_ID,
        at: t,
        externalId: s.id,
        url: null,
        time: Number.isFinite(last) ? last : null,
        text: describeSession({
          id: s.id,
          title: titles.get(s.id) ?? null,
          workspaceTitle: s.workspaceId ? bySession.get(s.id)?.title ?? null : null,
          lastEventAt: Number.isFinite(last) ? last : t,
          signals,
          tail: tailMessages(simple, 2, 1500),
        }),
      })
    }
    lastChanged = [...changedWs]
    const present = new Set(revisions.keys())
    await writeProgress((p) => {
      const seen = { ...(p?.seen ?? {}), ...advanced }
      for (const id of Object.keys(seen)) if (!present.has(id)) delete seen[id]
      return { initializedAt: p?.initializedAt ?? t, seen, lastChangedWorkspaceIds: lastChanged }
    })
    return items
  }

  return {
    /** Zero-model probe; single-flight. @returns {Promise<TdPendingItem[]>} */
    detect() {
      if (!detecting) detecting = runDetect().finally(() => (detecting = null))
      return detecting
    },

    /** Workspaces of the sessions the latest detect() reported as changed. */
    lastChangedWorkspaceIds() {
      if (lastChanged.length) return [...lastChanged]
      const p = /** @type {any} */ (store.getChannel(CONVERSATION_CHANNEL_ID)?.progress)
      return Array.isArray(p?.lastChangedWorkspaceIds) ? [...p.lastChangedWorkspaceIds] : []
    },

    /**
     * Anchor states for conversation events: archived or vanished sessions are closed.
     * @param {{externalId:string}[]} anchors
     */
    async anchorStates(anchors) {
      if (!anchors.length) return {}
      const revs = await dsh.listRevisions()
      return conversationAnchorStates(anchors, { archivedIds: dsh.archivedIds(), existingIds: revs.length ? revs.map((r) => r.id) : null })
    },

    /**
     * Sessions with human activity after `sinceMs`, excluding plugin sessions,
     * sub/side sessions, excluded workspaces and archived sessions.
     * @param {number} sinceMs
     * @param {number} [limit]
     */
    async changedSessions(sinceMs, limit = 50) {
      const sessions = await dsh.listSessions()
      const own = ownSessionIds()
      const excluded = new Set(excludedWorkspaceIds())
      const archived = new Set(dsh.archivedIds())
      const { bySession } = workspaceIndex()
      return sessions
        .filter((s) => !s.blank && !s.origin && !s.parentSessionId && !own.has(s.id) && !archived.has(s.id))
        .filter((s) => !excluded.has(bySession.get(s.id)?.id ?? ''))
        .filter((s) => s.updatedAt > sinceMs)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, limit)
        .map((s) => ({ sessionId: s.id, title: s.title, workspaceId: bySession.get(s.id)?.id ?? null, updatedAt: s.updatedAt, running: s.running }))
    },

    /**
     * Last `turns` exchanges of a session. Refuses plugin sessions and
     * sessions in excluded workspaces.
     * @param {string} sessionId
     * @param {number} [turns]
     * @returns {Promise<{ok:true, sessionId:string, title:string|null, workspaceId:string|null, messages:{role:'user'|'assistant', at:number, text:string}[]} | {ok:false, code:'not-found'|'excluded'|'read-failed', message:string}>}
     */
    async sessionTail(sessionId, turns = 3) {
      const n = Math.max(1, Math.min(20, Math.trunc(Number(turns) || 3)))
      const sessions = await dsh.listSessions()
      const s = sessions.find((x) => x.id === sessionId)
      if (!s) return { ok: false, code: 'not-found', message: `Unknown session ${sessionId}` }
      const { bySession } = workspaceIndex()
      const wsId = bySession.get(sessionId)?.id ?? null
      if (ownSessionIds().has(sessionId) || s.origin || (wsId && excludedWorkspaceIds().includes(wsId))) {
        return { ok: false, code: 'excluded', message: 'This session belongs to the plugin, a sub/side agent or an excluded workspace' }
      }
      try {
        const events = await dsh.readEvents(sessionId)
        return { ok: true, sessionId, title: s.title, workspaceId: wsId, messages: tailMessages(toSimpleEvents(events), n) }
      } catch (err) {
        return { ok: false, code: 'read-failed', message: String(/** @type {Error} */ (err)?.message ?? err) }
      }
    },

    /**
     * Last human message time per workspace (null when none).
     * @returns {Promise<Record<string, number|null>>}
     */
    async workspaceActivity() {
      const sessions = await dsh.listSessions()
      const updated = new Map(sessions.filter((s) => !s.blank && !s.origin).map((s) => [s.id, s.updatedAt]))
      /** @type {Record<string, number|null>} */
      const out = {}
      for (const w of dsh.workspaces()) {
        let best = null
        for (const sid of w.sessionIds) {
          const u = updated.get(sid)
          if (u !== undefined && (best === null || u > best)) best = u
        }
        out[w.id] = best
      }
      return out
    },

    /** Workspace titles for the wake context. */
    workspaceTitles() {
      return dsh.workspaces().map((w) => ({ id: w.id, title: w.title }))
    },
  }
}

/** @typedef {ReturnType<typeof createConversationSource>} ConversationSource */
