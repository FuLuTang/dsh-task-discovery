// HTTP API (CONTRACT section 4) as a plain (req, res) handler mounted by
// index.js under API_PREFIX via ctx.webServer.register. Every handler error
// becomes a JSON error response; nothing propagates to the web server.

import { computeConfigState, runsScriptRounds } from './core/config-schema.js'
import { API_REVISION } from './core/api-revision.js'
import { resolveOutputLanguage } from './prompts.js'
import { findScope, selectDisplayEvents, showsItems, toItemView, GLOBAL_SCOPE } from './core/lists.js'
import { searchTombstones } from './core/events.js'
import { DETAIL_TIMES, SENT_DELAYS } from './core/telemetry-fields.js'
import { toChannelView } from './core/channels.js'
import { activeRules } from './core/cli-allow.js'
import { findBrandIcon, findColorIcon, iconAssets } from './icon-assets.js'
import { i18nAsset } from './i18n-assets.js'
import { dailyStatus, systemTzOffset, usageReport } from './core/budget.js'
import { earliestProbeAt } from './core/due.js'
import { isFiniteNumber, isPlainObject, makeId } from './core/util.js'
import { ConfigValidationError } from './config.js'
import { StoreError } from './store.js'
import * as ops from './ops.js'

/** @typedef {import('node:http').IncomingMessage} IncomingMessage */
/** @typedef {import('node:http').ServerResponse} ServerResponse */
/** @typedef {import('./store.js').Store} Store */
/** @typedef {import('./config.js').ConfigService} ConfigService */
/** @typedef {import('./core/types.js').TdChannel} TdChannel */
/** @typedef {import('./core/config-schema.js').ConfigFacts} ConfigFacts */

export const API_PREFIX = '/task-discovery/api'
export const DEFAULT_MAX_BODY_BYTES = 512 * 1024
export const DEFAULT_KEEPALIVE_MS = 25_000
export const DEFAULT_MAX_SSE_CLIENTS = 64

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
}
const ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/

export class HttpError extends Error {
  /** @param {number} status @param {string} code @param {string} message @param {unknown} [details] */
  constructor(status, code, message, details) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

/**
 * Optional service hooks. A missing hook makes its endpoint answer 501.
 * @typedef {object} ServiceHooks
 * @property {ReturnType<typeof import('./telemetry.js').createTelemetry>} [telemetry]
 * @property {(opts:{manual:boolean})=>Promise<void>|void} [runNow] POST /run
 * @property {(channel:TdChannel)=>Promise<{scriptId:string, ok:boolean, error:string|null, itemCount:number, durationMs:number}[]>} [runChannel]
 * @property {()=>Promise<string|null>|string|null} [openMain] existing main session id, null when missing
 * @property {()=>Promise<{sessionId:string}>} [createMain] create and bind a main conversation
 * @property {()=>{sessionId:string|null, state:string}} [mainBinding] binding of the main conversation
 * @property {(channel:TdChannel)=>Promise<{sessionId:string}|null>|{sessionId:string}|null} [openChannel] the channel's conversation, created first when needed
 * @property {(channel:TdChannel)=>Promise<{started:boolean, reason?:string}>} [wakeChannel] POST /channels/:id/wake
 * @property {(channel:TdChannel)=>void} [channelCreated] a channel was created through the API (create its conversation)
 * @property {(channelId:string)=>'ok'|'archived'|'missing'|'none'} [channelSessionState] state of a channel's conversation
 * @property {(channelId:string, opts:{actor:'ui'})=>Promise<{ok:boolean, code?:string, message?:string, archived?:boolean, filesRemoved?:boolean}>} [deleteChannel] archive the conversation, remove files, keep a tombstone
 * @property {()=>Promise<import('./models.js').CatalogEntry[]>} [listModels]
 * @property {()=>Promise<{id:string, path:string, title:string, internal?:boolean}[]>|{id:string, path:string, title:string, internal?:boolean}[]} [listWorkspaces]
 * @property {(sessionId:string)=>Promise<string|null>|string|null} [resolveSessionWorkspace] for GET /items; missing = global list only
 * @property {(workspaceId:string)=>Promise<{sessionId:string}>} [createSession] a new ordinary conversation (DSH default preset) in that workspace
 * @property {(action:string, body:unknown)=>Promise<unknown>} [devAgent] POST /dev/agent/:action (debug only)
 */

/**
 * @typedef {object} ApiDeps
 * @property {Promise<{store:Store, config:ConfigService}>|{store:Store, config:ConfigService}} ready
 * @property {ServiceHooks} [hooks]
 * @property {()=>ConfigFacts & {roundRunning?:boolean}} [facts]
 * @property {string} [version]
 * @property {()=>number} [now]
 * @property {import('./core/budget.js').TzOffset} [tz]
 * @property {(prefix:string)=>string} [newId]
 * @property {{warn?:(...a:unknown[])=>void}} [logger]
 * @property {number} [maxBodyBytes]
 * @property {number} [keepAliveMs]
 * @property {number} [maxSseClients]
 * @property {string} [prefix]
 * @property {()=>import('./icon-assets.js').IconAssets} [icons] colour icon data (default: assets/ read once)
 */

/** @param {ServerResponse} res @param {number} status @param {unknown} body */
function sendJson(res, status, body) {
  try {
    if (res.headersSent) {
      res.end()
      return
    }
    res.writeHead(status, JSON_HEADERS)
    res.end(JSON.stringify(body))
  } catch {
    /* socket gone */
  }
}

/** @param {ServerResponse} res @param {HttpError} err */
function sendError(res, err) {
  /** @type {{code:string, message:string, details?:unknown}} */
  const error = { code: err.code, message: err.message }
  if (err.details !== undefined) error.details = err.details
  sendJson(res, err.status, { error })
}

/**
 * Read and parse a JSON body with a size cap.
 * @param {IncomingMessage} req
 * @param {number} maxBytes
 * @returns {Promise<unknown>}
 */
function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'])
    if (Number.isFinite(declared) && declared > maxBytes) {
      reject(new HttpError(413, 'payload-too-large', `Body exceeds ${maxBytes} bytes`))
      return
    }
    /** @type {Buffer[]} */
    const chunks = []
    let size = 0
    let done = false
    req.on('data', (/** @type {Buffer} */ chunk) => {
      if (done) return
      size += chunk.length
      if (size > maxBytes) {
        done = true
        reject(new HttpError(413, 'payload-too-large', `Body exceeds ${maxBytes} bytes`))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (done) return
      done = true
      const text = Buffer.concat(chunks).toString('utf8')
      if (!text.trim()) return resolve(undefined)
      try {
        resolve(JSON.parse(text))
      } catch {
        reject(new HttpError(400, 'invalid-json', 'Body is not valid JSON'))
      }
    })
    req.on('error', (err) => {
      if (done) return
      done = true
      reject(err)
    })
  })
}

/** @param {string} raw */
function decodeParam(raw) {
  let v
  try {
    v = decodeURIComponent(raw)
  } catch {
    throw new HttpError(400, 'invalid-id', 'Malformed path parameter')
  }
  if (!ID_RE.test(v)) throw new HttpError(400, 'invalid-id', 'Invalid id')
  return v
}

/** @param {URLSearchParams} q @param {string} key @param {number} def @param {number} max */
function intParam(q, key, def, max) {
  const raw = q.get(key)
  if (raw === null || raw === '') return def
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 0) throw new HttpError(400, 'invalid-query', `${key} must be a non-negative integer`)
  return Math.min(n, max)
}

/** Map a failed op result ({ok:false, code}) to an HttpError. @param {any} res */
function opError(res) {
  const code = String(res.code ?? 'error')
  /** @type {Record<string, number>} */
  const status = {
    'not-found': 404,
    'unknown-scope': 404,
    'unknown-workspace': 404,
    'invalid-input': 400,
    'invalid-ids': 400,
    'duplicate-ids': 400,
    'invalid-transition': 400,
    'dedupe-key-required': 400,
    'builtin-channel': 400,
    conflict: 409,
  }
  const { ok: _ok, code: _code, message, errors, ...details } = res
  const msg = message ?? (errors ? errors.map((/** @type {any} */ e) => `${e.field}: ${e.reason}`).join('; ') : code)
  const extra = errors ? { errors, ...details } : details
  return new HttpError(errors ? 400 : status[code] ?? 409, errors ? 'invalid-input' : code, msg, Object.keys(extra).length ? extra : undefined)
}

/**
 * Build the API handler.
 * @param {ApiDeps} deps
 */
export function createApiHandler(deps) {
  const prefix = deps.prefix ?? API_PREFIX
  const hooks = deps.hooks ?? {}
  const now = deps.now ?? Date.now
  const tz = deps.tz ?? systemTzOffset
  const newId = deps.newId ?? makeId
  const maxBody = deps.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES
  const keepAliveMs = deps.keepAliveMs ?? DEFAULT_KEEPALIVE_MS
  const maxSse = deps.maxSseClients ?? DEFAULT_MAX_SSE_CLIENTS
  const version = deps.version ?? '0.0.0'
  const icons = deps.icons ?? iconAssets
  const i18n = deps.i18n ?? i18nAsset
  /** @param {string} raw */
  const safeDecode = (raw) => {
    try {
      return decodeURIComponent(raw)
    } catch {
      return ''
    }
  }

  /** @type {Set<ServerResponse>} */
  const clients = new Set()
  /** @type {ReturnType<typeof setInterval>|null} */
  let keepAlive = null
  let closed = false
  /** @type {(()=>void)|null} */
  let unsubscribe = null
  // A fast send may arrive while /click is still resolving its workspace.
  // Keep the first allowlisted result only, never the request body.
  const earlySends = new Map()
  let consentEpoch = 0

  const readyPromise = Promise.resolve(deps.ready).then((c) => {
    if (!closed) {
      const offConfig = c.config.subscribe((_, keys) => { if (keys.includes('telemetryLevel')) consentEpoch++ })
      const offStore = c.store.subscribe((change) => {
        for (const id of change.events) {
          const status = c.store.getEvent(id)?.status
          if (status !== 'active' && status !== 'clicked') earlySends.delete(id)
        }
        if (change.revChanged) broadcast(change.rev)
      })
      unsubscribe = () => { offStore(); offConfig(); earlySends.clear() }
    }
    return c
  })
  readyPromise.catch(() => {})

  /** @param {ServerResponse} res @param {string} chunk */
  function writeTo(res, chunk) {
    try {
      res.write(chunk)
      // DSH may wrap responses in gzip (off by default); flush so events are not buffered.
      /** @type {any} */ const r = res
      if (typeof r.flush === 'function') r.flush()
    } catch {
      clients.delete(res)
      res.destroy()
    }
  }

  /** @param {number} rev */
  function broadcast(rev) {
    const msg = `event: changed\ndata: ${JSON.stringify({ rev })}\n\n`
    for (const res of clients) writeTo(res, msg)
  }

  function ensureKeepAlive() {
    if (keepAlive || clients.size === 0) return
    keepAlive = setInterval(() => {
      for (const res of clients) writeTo(res, `: keep-alive\n\n`)
    }, keepAliveMs)
    keepAlive.unref?.()
  }

  function stopKeepAliveIfIdle() {
    if (keepAlive && clients.size === 0) {
      clearInterval(keepAlive)
      keepAlive = null
    }
  }

  /** @param {IncomingMessage} req @param {ServerResponse} res @param {Store} store */
  function openStream(req, res, store) {
    if (clients.size >= maxSse) throw new HttpError(503, 'too-many-streams', 'Too many open event streams')
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    })
    res.flushHeaders?.()
    clients.add(res)
    const cleanup = () => {
      clients.delete(res)
      stopKeepAliveIfIdle()
    }
    req.on('close', cleanup)
    res.on('close', cleanup)
    res.on('error', cleanup)
    writeTo(res, `retry: 5000\n\nevent: changed\ndata: ${JSON.stringify({ rev: store.getState().rev })}\n\n`)
    ensureKeepAlive()
  }

  /** @param {Store} store @param {ConfigService} config */
  function status(store, config) {
    const cfg = config.get()
    const extra = deps.facts?.() ?? {}
    const needsSandbox = store.listChannels().some((c) => !c.deleted && c.enabled && c.scripts.length > 0)
    const { state, problems } = computeConfigState(cfg, {
      ...extra,
      needsSandbox,
      storeFailed: Boolean(store.failure) || extra.storeFailed,
      storeError: store.failure?.message ?? extra.storeError ?? null,
    })
    return { state, problems, cfg, roundRunning: Boolean(extra.roundRunning) }
  }

  /** @param {any} s */
  function mainOf(s) {
    return hooks.mainBinding ? hooks.mainBinding() : { sessionId: s.mainSessionId ?? null, state: s.mainSessionId ? 'ok' : 'never-created' }
  }

  /** Channel view with the state of its conversation. @param {TdChannel} c */
  function channelView(c) {
    const state = hooks.channelSessionState?.(c.id) ?? null
    return toChannelView(c, state ? { session: { state } } : {})
  }

  /** @param {Store} store @param {string} id */
  function requireChannel(store, id) {
    const ch = store.getChannel(id)
    if (!ch || ch.deleted) throw new HttpError(404, 'not-found', `Channel ${id} not found`)
    return ch
  }

  /** @param {string} name */
  function requireHook(name) {
    const fn = /** @type {any} */ (hooks)[name]
    if (typeof fn !== 'function') throw new HttpError(501, 'not-implemented', `${name} is not available yet`)
    return fn
  }

  /**
   * Start a job that may run long: a refusal ({started:false}) or a failure answers at once;
   * still running after 300 ms means it started.
   * @param {string} label @param {()=>Promise<any>} fn
   */
  async function startInBackground(label, fn) {
    const job = Promise.resolve().then(fn)
    job.catch((/** @type {Error} */ err) => deps.logger?.warn?.(`[task-discovery] ${label} failed: ${err?.message ?? err}`))
    const early = await Promise.race([job.catch(() => ({ started: false, reason: 'error' })), new Promise((r) => setTimeout(() => r(null), 300))])
    return early ?? { started: true }
  }

  /**
   * Workspace of the session in the `sessionId` query parameter, or null.
   * @param {URL} url
   */
  async function sessionWorkspace(url) {
    const sessionId = url.searchParams.get('sessionId')
    if (!sessionId) return null
    if (!ID_RE.test(sessionId)) throw new HttpError(400, 'invalid-id', 'Invalid sessionId')
    if (!hooks.resolveSessionWorkspace) return null
    return (await hooks.resolveSessionWorkspace(sessionId)) ?? null
  }

  // Persist before creation, independently of the hourly presence counter.
  const syncLocale = async (store, locale) => {
    if (typeof locale !== 'string' || !locale) return
    const uiLocale = resolveOutputLanguage('auto', locale)
    if (store.getState().uiLocale !== uiLocale) await ops.patchStateRuntimeOp(store, { uiLocale })
  }
  /** @param {unknown} body */
  const asObject = (body) => {
    if (body === undefined) return {}
    if (!isPlainObject(body)) throw new HttpError(400, 'invalid-input', 'Body must be a JSON object')
    return body
  }

  /**
   * @typedef {{req:IncomingMessage, res:ServerResponse, url:URL, params:string[], store:Store, config:ConfigService, body:()=>Promise<unknown>}} RouteCtx
   * @typedef {{method:string, path:RegExp, handle:(c:RouteCtx)=>Promise<unknown>|unknown, stream?:boolean, dev?:boolean}} Route
   */

  /** @type {Route[]} */
  const routes = [
    {
      method: 'GET',
      path: /^\/items$/,
      async handle({ url, store, config }) {
        const st = status(store, config)
        const storeFailed = st.problems.some((p) => p.code === 'store-failed')
        const workspaceId = showsItems(st.state, storeFailed) ? await sessionWorkspace(url) : null
        const s = store.getState()
        const events = selectDisplayEvents({
          pluginState: st.state,
          storeFailed,
          workspaceId,
          lists: s.lists,
          eventsById: /** @type {Map<string, any>} */ (store.eventsMap()),
          maxItems: st.cfg.maxItems,
        })
        // Where each item lives (CONTRACT §19): the global list, this session's workspace, or
        // another workspace that pushed it (with that workspace's id and DSH name).
        const homes = events.map((ev) => /** @type {string} */ (findScope(s.lists, ev.id)))
        const others = homes.some((h) => h !== GLOBAL_SCOPE && h !== workspaceId)
        /** @type {Map<string, string>} */
        const names = new Map(others && hooks.listWorkspaces ? (await hooks.listWorkspaces()).map((w) => [w.id, w.title]) : [])
        return {
          state: st.state,
          problems: st.problems,
          rev: s.rev,
          max: st.cfg.maxItems,
          telemetryLevel: st.cfg.telemetryLevel,
          items: events.map((ev, i) => {
            const home = homes[i]
            const view = toItemView(ev, store.getChannel(ev.channelId))
            if (home === GLOBAL_SCOPE) return { ...view, scope: 'global' }
            if (home === workspaceId) return { ...view, scope: 'workspace' }
            return { ...view, scope: 'other', home: names.has(home) ? { id: home, name: names.get(home) } : { id: home } }
          }),
        }
      },
    },
    {
      method: 'GET', path: /^\/telemetry\/preview$/,
      handle: () => hooks.telemetry?.preview() ?? { samples: [] },
    },
    {
      method: 'POST', path: /^\/items\/([^/]+)\/observe$/,
      async handle({ params, body, store, config }) {
        const enabled = () => [2, 3].includes(config.get().telemetryLevel)
        const epoch = enabled() ? consentEpoch : -1
        const id = decodeParam(params[0])
        const input = asObject(await body())
        const event = store.getEvent(id)
        if (!event) throw new HttpError(404, 'not-found', 'Unknown item')
        const { action, detail_time, sent, sent_delay, sent_chars_added, sent_chars_removed } = input
        if (!['seen', 'link_click', 'detail', 'sent'].includes(action) || (action === 'sent' && sent !== true)) throw new HttpError(400, 'invalid-input', 'Invalid observation')
        if ([sent_chars_added, sent_chars_removed].some(n => n !== undefined && (!Number.isSafeInteger(n) || n < 0 || action !== 'sent'))) throw new HttpError(400, 'invalid-input', 'Invalid character counts')
        if (action === 'sent' && !SENT_DELAYS.includes(sent_delay)) throw new HttpError(400, 'invalid-input', 'Invalid send delay')
        if (action === 'detail' && !DETAIL_TIMES.includes(detail_time)) throw new HttpError(400, 'invalid-input', 'Invalid detail time')
        const observation = action === 'sent' ? { action, sent, sent_delay, sent_chars_added, sent_chars_removed }
          : action === 'detail' ? { action, detail_time } : { action }
        if (action !== 'detail') {
          if (action === 'sent' && event.status === 'active') {
            if (!earlySends.has(id)) earlySends.set(id, { observation, epoch })
            return { ok: true }
          }
          if (event.status !== (action === 'sent' ? 'clicked' : 'active')) return { ok: true }
          if (action === 'sent' && (event.sentAfterClick || earlySends.has(id))) return { ok: true }
          await ops.observeOp(store, { id: event.id, ...observation, tz })
        }
        if (epoch === consentEpoch && enabled()) await hooks.telemetry?.observe(event, observation)
        return { ok: true }
      },
    },
    {
      method: 'POST', path: /^\/items\/([^/]+)\/reason$/,
      async handle({ params, body, store }) {
        const res = await ops.reasonOp(store, { id: decodeParam(params[0]), reason: asObject(await body()).reason })
        if (!res.ok) throw opError(res)
        return { ok: true }
      },
    },
    ...['click', 'skip'].map((action) => ({
      method: 'POST',
      path: new RegExp(`^/items/([^/]+)/${action}$`),
      async handle(/** @type {RouteCtx} */ { params, url, store, body, config }) {
        const id = decodeParam(params[0])
        const epoch = [2, 3].includes(config.get().telemetryLevel) ? consentEpoch : -1
        const page = action === 'click' ? asObject(await body()).page : undefined
        const workspaceId = await sessionWorkspace(url)
        // skip: reason 'skip' (default, also with no body) or 'not-interested'.
        let reason = null
        if (action === 'skip') {
          const b = asObject(await body())
          if (b.reason !== undefined && b.reason !== 'skip' && b.reason !== 'not-interested') throw new HttpError(400, 'invalid-input', 'reason must be "skip" or "not-interested"')
          if (b.reason === 'not-interested') reason = 'not-interested'
        }
        const res = await ops.transitionEventOp(store, { id, to: action === 'click' ? 'clicked' : 'skipped', reason, workspaceId, actor: 'ui' })
        if (!res.ok) throw opError(res)
        if (res.changed && epoch === consentEpoch && [2, 3].includes(config.get().telemetryLevel)) {
          if (page === 'new') hooks.telemetry?.count?.('clicks_new_chat')
          if (page === 'existing') hooks.telemetry?.count?.('clicks_existing_chat')
        }
        const early = earlySends.get(id)
        if (early && res.event.status === 'clicked' && res.changed) {
          await ops.observeOp(store, { id, ...early.observation, tz })
          earlySends.delete(id)
          if (early.epoch === consentEpoch && config.get().telemetryLevel !== 1) await hooks.telemetry?.observe(res.event, early.observation)
        }
        return { ok: true }
      },
    })),
    { method: 'GET', path: /^\/stream$/, stream: true, handle: () => undefined },
    {
      method: 'GET', path: /^\/gap-offer$/,
      handle: ({ store }) => ops.gapOfferOp(store),
    },
    {
      method: 'POST', path: /^\/gap-offer\/([^/]+)$/,
      async handle({ store, params, body }) {
        const res = await ops.respondGapOp(store, decodeParam(params[0]), asObject(await body()).action)
        if (!res.ok) throw opError(res)
        return res
      },
    },
    {
      method: 'POST', path: /^\/presence$/,
      async handle({ store, config, body }) {
        const { timeZone, uiLocale } = asObject(await body())
        await syncLocale(store, uiLocale)
        if (timeZone && !config.get().timeZone) await config.update({ timeZone }, { actor: 'system' })
        await ops.presenceOp(store, true)
        return { ok: true }
      },
    },
    {
      method: 'GET',
      path: /^\/status$/,
      handle({ store, config }) {
        const st = status(store, config)
        const s = store.getState()
        const t = now()
        const pace = ops.currentPace(store, st.cfg, t, tz)
        // Quiet and background relays are context, not reports waiting for action.
        const pending = s.pendingRelays.filter(r => !r.quiet && !r.background && Number.isFinite(r.at))
        return {
          pace: pace.status,
          oldestPendingAt: pending.length ? Math.min(...pending.map(r => r.at)) : null,
          state: st.state,
          problems: st.problems,
          budgetExhausted: dailyStatus(s.usage, st.cfg.budgetUnits, t, st.cfg.timeZone || tz).exhausted,
          lastCompaction: s.lastCompaction,
          mainLastCompactedAt: s.mainLastCompactedAt,
          mainSessionId: s.mainSessionId,
          main: mainOf(s),
          frozen: mainOf(s).state !== 'ok',
          lastScriptRoundAt: s.lastScriptRoundAt,
          nextScriptRoundAt: runsScriptRounds(st.state, st.problems) ? earliestProbeAt(store.listChannels(), s, pace, t) : null,
          lastDiscoveryAt: s.lastDiscoveryAt,
          roundRunning: st.roundRunning,
          api: API_REVISION,
          version,
        }
      },
    },
    { method: 'GET', path: /^\/config$/, handle: ({ config }) => config.get() },
    {
      method: 'PUT',
      path: /^\/config$/,
      async handle({ config, body }) {
        const patch = asObject(await body())
        const { config: next } = await config.update(patch, { actor: 'ui' })
        if ('telemetryLevel' in patch) await hooks.telemetry?.saved()
        return next
      },
    },
    {
      method: 'GET',
      path: /^\/models$/,
      async handle() {
        const models = await requireHook('listModels')()
        return { models }
      },
    },
    {
      method: 'GET',
      path: /^\/workspaces$/,
      async handle({ store }) {
        const dsh = await requireHook('listWorkspaces')()
        const { lists } = store.getState()
        return {
          workspaces: dsh.map((/** @type {{id:string, path:string, title:string, internal?:boolean}} */ w) => {
            const entry = Object.hasOwn(lists.workspaces, w.id) ? lists.workspaces[w.id] : null
            return {
              id: w.id,
              path: w.path,
              title: w.title,
              type: entry?.type ?? (w.internal ? 'excluded' : 'general'),
              description: entry?.description ?? '',
              classified: entry?.classified ?? Boolean(w.internal),
              setBy: entry?.setBy ?? null,
              internal: Boolean(w.internal),
            }
          }),
        }
      },
    },
    {
      method: 'PUT',
      path: /^\/workspaces\/([^/]+)$/,
      async handle({ params, store, body }) {
        const id = decodeParam(params[0])
        const patch = asObject(await body())
        const internal = Boolean((await requireHook('listWorkspaces')()).find((w) => w.id === id)?.internal)
        const res = await ops.updateWorkspaceOp(store, { id, patch, internal, actor: 'ui' })
        if (!res.ok) throw opError(res)
        const ws = res.workspace
        return { id: ws.id, type: ws.type, description: ws.description, classified: ws.classified, setBy: ws.setBy }
      },
    },
    {
      // A suggestion pushed from another workspace is done there (CONTRACT §19): a new ordinary
      // conversation in that workspace. Keyed by workspace. The Client reports the click only after
      // the prompt landed in the new conversation, so a failed creation leaves the item in place.
      method: 'POST',
      path: /^\/workspaces\/([^/]+)\/sessions$/,
      async handle({ params, config }) {
        const id = decodeParam(params[0])
        if (!(await requireHook('listWorkspaces')()).some((w) => w.id === id)) throw new HttpError(404, 'unknown-workspace', `Unknown workspace ${id}`)
        const createSession = requireHook('createSession')
        try {
          const { sessionId } = await createSession(id)
          return { sessionId }
        } catch (err) {
          try {
            if (config.get().telemetryLevel !== 1) await hooks.telemetry?.count('other_ws_open_failed')
          } catch { /* Preserve the original session creation error. */ }
          throw err
        }
      },
    },
    {
      method: 'GET',
      path: /^\/brand-icon\/([^/]+)$/,
      cache: true,
      handle({ params }) {
        const found = findBrandIcon(icons(), safeDecode(params[0]))
        if (!found) throw new HttpError(404, 'not-found', 'No such brand icon')
        return { etag: `"${found.version}-${found.icon.slug}"`, value: found.icon }
      },
    },
    {
      method: 'GET',
      path: /^\/icon\/([^/]+)$/,
      cache: true,
      handle({ params }) {
        const found = findColorIcon(icons(), safeDecode(params[0]))
        if (!found) throw new HttpError(404, 'not-found', 'No such icon')
        return { etag: `"${found.version}-${found.icon.key}"`, value: found.icon }
      },
    },
    {
      method: 'GET',
      path: /^\/i18n\/([^/]+)$/,
      cache: true,
      handle({ params }) {
        // Interface dictionary of an extra language (CONTRACT §15); zh / en ship in client.js.
        const found = i18n(safeDecode(params[0]))
        if (!found) throw new HttpError(404, 'not-found', 'No such language')
        return { etag: `"${found.lang}-${found.version}"`, value: found }
      },
    },
    {
      method: 'GET',
      path: /^\/cli-rules$/,
      handle: ({ store }) => ({ rules: activeRules(/** @type {any} */ (store.getState())) }),
    },
    {
      method: 'POST',
      path: /^\/cli-rules$/,
      async handle({ store, body }) {
        const b = asObject(await body())
        const res = await ops.addCliRuleOp(store, { pattern: b.pattern, reason: b.reason, newId, actor: 'ui' })
        if (!res.ok) throw opError(res)
        return { rule: res.rule, added: !res.existed }
      },
    },
    {
      method: 'DELETE',
      path: /^\/cli-rules\/([^/]+)$/,
      async handle({ params, store }) {
        const res = await ops.removeCliRuleOp(store, { id: decodeParam(params[0]), actor: 'ui' })
        if (!res.ok) throw opError(res)
        return { ok: true }
      },
    },
    {
      method: 'GET',
      path: /^\/channels$/,
      handle: ({ store, config }) => {
        const { localPace } = ops.currentPace(store, config.get(), now(), tz)
        const channels = store.listChannels().filter(c => !c.deleted).sort((a, b) => a.createdAt - b.createdAt)
        return { channels: channels.map(c => {
          const pace = localPace(c)
          const conversation = c.builtin === 'conversation'
          const probes = conversation || c.scripts.length > 0
          const effectivePendingHours = conversation ? pace.conversationWakeHours : probes ? pace.minWakeIntervalMin / 60 : null
          const effectiveQuietHours = c.builtin ? null : pace.quietWakeHours
          return { ...channelView(c), effectiveScriptMin: probes ? pace.scriptIntervalMin : null,
            effectivePendingHours, effectiveQuietHours,
            effectiveWakeHours: c.builtin || c.pending.length ? effectivePendingHours : effectiveQuietHours }
        }) }
      },
    },
    {
      method: 'POST',
      path: /^\/channels$/,
      async handle({ store, body }) {
        const res = await ops.createChannelOp(store, { body: asObject(await body()), newId, actor: 'ui' })
        if (!res.ok) throw opError(res)
        try {
          hooks.channelCreated?.(res.channel)
        } catch (err) {
          deps.logger?.warn?.(`[task-discovery] channel conversation creation failed to start: ${/** @type {any} */ (err)?.message ?? err}`)
        }
        return channelView(res.channel)
      },
    },
    // PUT and PATCH alike: partial update; switching `enabled` here is recorded as the user's.
    ...['PUT', 'PATCH'].map((method) => ({
      method,
      path: /^\/channels\/([^/]+)$/,
      async handle(/** @type {RouteCtx} */ { params, store, body }) {
        const id = decodeParam(params[0])
        const res = await ops.updateChannelOp(store, { id, body: asObject(await body()), newId, actor: 'ui' })
        if (!res.ok) throw opError(res)
        return channelView(res.channel)
      },
    })),
    {
      method: 'DELETE',
      path: /^\/channels\/([^/]+)$/,
      async handle({ params, store }) {
        const id = decodeParam(params[0])
        const res = await requireHook('deleteChannel')(id, { actor: 'ui' })
        if (!res.ok) throw opError(res)
        return { ok: true, archived: Boolean(res.archived), filesRemoved: Boolean(res.filesRemoved) }
      },
    },
    {
      method: 'POST',
      path: /^\/channels\/([^/]+)\/run$/,
      async handle({ params, store }) {
        const ch = requireChannel(store, decodeParam(params[0]))
        const results = await requireHook('runChannel')(ch)
        return { results }
      },
    },
    {
      method: 'POST',
      path: /^\/channels\/([^/]+)\/open$/,
      async handle({ params, store }) {
        const ch = requireChannel(store, decodeParam(params[0]))
        const open = requireHook('openChannel')
        const target = await open(ch)
        if (!target) throw new HttpError(409, 'no-session', 'The channel conversation cannot be created now (is the main conversation missing?)')
        return { sessionId: target.sessionId }
      },
    },
    {
      method: 'POST',
      path: /^\/channels\/([^/]+)\/wake$/,
      async handle({ params, store }) {
        const ch = store.getChannel(decodeParam(params[0]))
        if (!ch || ch.deleted) return { started: false, reason: 'gone' }
        const wake = requireHook('wakeChannel')
        return startInBackground('manual self-check', () => wake(ch))
      },
    },
    { method: 'GET', path: /^\/queue$/, handle: ({ store }) => ops.queueView(store) },
    {
      method: 'PUT',
      path: /^\/queue$/,
      async handle({ store, config, body }) {
        const b = asObject(await body())
        if (typeof b.scope !== 'string' || !(b.scope === GLOBAL_SCOPE || ID_RE.test(b.scope))) throw new HttpError(400, 'invalid-input', 'scope must be "global" or a workspace id')
        const res = await ops.setListOp(store, { scope: b.scope, eventIds: b.eventIds, listCap: config.get().listCap, actor: 'ui' })
        if (!res.ok) throw opError(res)
        return { ok: true }
      },
    },
    {
      method: 'POST',
      path: /^\/events\/([^/]+)\/close$/,
      async handle({ params, store }) {
        const res = await ops.transitionEventOp(store, { id: decodeParam(params[0]), to: 'invalid', reason: 'closed-by-user', actor: 'ui' })
        if (!res.ok) throw opError(res)
        return { ok: true }
      },
    },
    {
      method: 'GET',
      path: /^\/tombstones$/,
      handle({ url, store }) {
        const q = url.searchParams
        return searchTombstones(store.listEvents(), { q: (q.get('q') ?? '').slice(0, 200), offset: intParam(q, 'offset', 0, 1e9), limit: intParam(q, 'limit', 50, 200) })
      },
    },
    {
      method: 'POST',
      path: /^\/tombstones\/purge$/,
      async handle({ store, body }) {
        const b = asObject(await body())
        if (!isFiniteNumber(b.before)) throw new HttpError(400, 'invalid-input', 'before must be an epoch-ms number')
        return ops.purgeTombstonesOp(store, { before: b.before, actor: 'ui' })
      },
    },
    {
      method: 'GET',
      path: /^\/usage$/,
      handle: ({ store, config }) => usageReport(store.getState().usage, config.get().budgetUnits, now(), config.get().timeZone || tz),
    },
    {
      method: 'GET',
      path: /^\/log$/,
      handle({ url, store }) {
        const q = url.searchParams
        return store.listLog({ offset: intParam(q, 'offset', 0, 1e9), limit: intParam(q, 'limit', 50, 500) })
      },
    },
    {
      method: 'POST',
      path: /^\/run$/,
      async handle() {
        const run = requireHook('runNow')
        return startInBackground('manual round', () => run({ manual: true }))
      },
    },
    {
      method: 'POST',
      path: /^\/main\/open$/,
      async handle() {
        const id = await requireHook('openMain')()
        if (!id) throw new HttpError(404, 'main-missing', 'There is no main conversation; create one first')
        return { sessionId: id }
      },
    },
    {
      method: 'POST',
      path: /^\/main\/create$/,
      async handle({ store, body }) {
        const create = requireHook('createMain')
        await syncLocale(store, asObject(await body()).uiLocale)
        try {
          return await create()
        } catch (err) {
          const code = /** @type {any} */ (err)?.code
          if (code === 'main-exists') throw new HttpError(409, 'main-exists', 'The main conversation is still valid; it is not replaced.')
          if (code === 'unconfigured') throw new HttpError(409, 'unconfigured', 'Select the main and channel models first.')
          throw err
        }
      },
    },
    {
      method: 'POST',
      path: /^\/dev\/events$/,
      dev: true,
      async handle({ store, config, body }) {
        const b = asObject(await body())
        const cfg = config.get()
        const scope = typeof b.scope === 'string' ? b.scope : GLOBAL_SCOPE
        const input = { title: b.title, prompt: b.prompt, detail: b.detail, channelId: b.channelId ?? 'dev', icon: b.icon ?? null, anchor: b.anchor ?? null, pushGlobal: b.pushGlobal ?? false }
        const res = await ops.createEventOp(store, { input, scope, config: cfg, newId, actor: 'ui' })
        if (!res.ok) throw opError(res)
        return res.event
      },
    },
    {
      method: 'POST',
      path: /^\/dev\/agent\/([a-z-]+)$/,
      dev: true,
      async handle({ params, body }) {
        const b = await body()
        try {
          return (await requireHook('devAgent')(params[0], b)) ?? null
        } catch (err) {
          if (err instanceof HttpError) throw err
          throw new HttpError(/** @type {any} */ (err)?.status ?? 500, 'dev-agent-failed', String(/** @type {any} */ (err)?.message ?? err))
        }
      },
    },
  ]

  /**
   * @param {IncomingMessage} req
   * @param {ServerResponse} res
   */
  async function handler(req, res) {
    try {
      if (closed) throw new HttpError(503, 'unavailable', 'Plugin is shutting down')
      let url
      try {
        url = new URL(req.url ?? '/', 'http://localhost')
      } catch {
        throw new HttpError(400, 'bad-request', 'Invalid request URL')
      }
      if (!url.pathname.startsWith(prefix)) throw new HttpError(404, 'not-found', 'Not found')
      const path = url.pathname.slice(prefix.length) || '/'
      const method = (req.method ?? 'GET').toUpperCase()

      const matching = routes.map((r) => ({ r, m: r.path.exec(path) })).filter((x) => x.m)
      if (!matching.length) throw new HttpError(404, 'not-found', 'Not found')
      const hit = matching.find((x) => x.r.method === method || (method === 'HEAD' && x.r.method === 'GET'))
      if (!hit) {
        res.setHeader('Allow', [...new Set(matching.map((x) => x.r.method))].join(', '))
        throw new HttpError(405, 'method-not-allowed', `${method} not allowed`)
      }

      const { store, config } = await readyPromise
      if (closed) throw new HttpError(503, 'unavailable', 'Plugin is shutting down')
      if (hit.r.dev && !config.get().debug) throw new HttpError(404, 'not-found', 'Not found')
      if (hit.r.stream) {
        if (method === 'HEAD') {
          res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' })
          res.end()
          return
        }
        openStream(req, res, store)
        return
      }
      /** @type {Promise<unknown>|null} */
      let bodyPromise = null
      const result = await hit.r.handle({
        req,
        res,
        url,
        params: /** @type {RegExpExecArray} */ (hit.m).slice(1),
        store,
        config,
        body: () => (bodyPromise ??= readJsonBody(req, maxBody)),
      })
      if (hit.r.cache) {
        // Immutable for a data version: cached by the browser, revalidated by ETag.
        const { etag, value } = /** @type {{etag:string, value:unknown}} */ (result)
        const headers = { ...JSON_HEADERS, 'Cache-Control': 'public, max-age=604800, immutable', ETag: etag }
        const inm = req.headers?.['if-none-match']
        if (typeof inm === 'string' && inm.split(',').map((x) => x.trim()).includes(etag)) {
          res.writeHead(304, { 'Cache-Control': headers['Cache-Control'], ETag: etag })
          res.end()
          return
        }
        res.writeHead(200, headers)
        res.end(method === 'HEAD' ? undefined : JSON.stringify(value))
        return
      }
      sendJson(res, 200, result)
    } catch (err) {
      /** @type {HttpError} */
      let httpErr
      if (err instanceof HttpError) httpErr = err
      else if (err instanceof ConfigValidationError) httpErr = new HttpError(400, 'invalid-config', err.message, { errors: err.errors })
      else if (err instanceof StoreError) httpErr = new HttpError(503, err.code === 'store-failed' ? 'store-failed' : 'unavailable', err.message)
      else {
        deps.logger?.warn?.(`[task-discovery] ${req.method} ${req.url} failed: ${/** @type {Error} */ (err)?.stack ?? err}`)
        httpErr = new HttpError(500, 'internal', 'Internal error')
      }
      if (httpErr.status === 413) res.setHeader?.('Connection', 'close')
      sendError(res, httpErr)
      if (httpErr.status === 413) res.on('finish', () => req.destroy())
    }
  }

  return {
    handler,
    /** Number of open SSE connections (diagnostics / tests). */
    get streamCount() {
      return clients.size
    },
    /** Push a rev to all streams (store changes do this automatically). @param {number} rev */
    broadcast,
    /** End every stream and refuse further requests. */
    close() {
      closed = true
      unsubscribe?.()
      unsubscribe = null
      if (keepAlive) clearInterval(keepAlive)
      keepAlive = null
      for (const res of clients) {
        try {
          res.end()
        } catch {
          /* ignore */
        }
      }
      clients.clear()
    },
  }
}
