import { randomUUID } from 'node:crypto'
import { readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import { atomicWriteFile } from './store.js'
import { currentPace, watchCapacity } from './ops.js'
import { DAY, HOUR } from './core/util.js'
import { dailyStatus, localDateKey, systemTzOffset } from './core/budget.js'
import { findScope } from './core/lists.js'
import { batches, COUNTERS, STAGES, turnFields } from './core/telemetry-bundle.js'
import { channelFields, commandClass, itemFields, dayBucket, DETAIL_TIMES } from './core/telemetry-fields.js'
import { baseline } from './core/telemetry-baseline.js'
import { computeConfigState } from './core/config-schema.js'
import { gdprZone } from './core/telemetry-default.js'
import { matureGaps } from './core/gaps.js'
import { TRIGGERS, ACTIONS } from './core/events.js'
import { createRedactor, REDACTION_VERSION } from './telemetry-redact.js'

const compress = promisify(gzip)
const endpoint = 'https://eu.i.posthog.com/batch/'
const api_key = 'phc_n7UiPZ8sCPkHLPQeHpnjyPa2XxFy8mLSWF67z6arvMBg'
const inc = (map, key) => { map[key] = (map[key] ?? 0) + 1 }

function hostFacts(ctx) {
  let dshVersion, language
  try { dshVersion = createRequire(process.argv[1] || import.meta.url)('@deepseek-ai/dsh/package.json').version } catch { /* embedded host */ }
  try {
    const locale = ctx.get('settings')?.describe().find(d => d.ns === 'locale' || d.ns?.endsWith(':locale'))
    language = (locale?.value?.preference || Intl.DateTimeFormat().resolvedOptions().locale).split('-')[0]
  } catch { /* no locale service */ }
  return { dshVersion, language, system: process.platform, gdprZone: gdprZone() }
}

// A single atomic spool keeps counters, anonymous identities and pending days in sync.
// Local join keys never cross the boundary in core/telemetry-bundle.js.
export function createTelemetry({ dir, ctx, store, config, configFacts = () => ({}), version, now = Date.now, tz = systemTzOffset, fetcher = globalThis.fetch, redactor, uuid = randomUUID, logger }) {
  const file = join(dir, 'telemetry.json')
  const today = () => localDateKey(now(), tz)
  const facts = hostFacts(ctx)
  let data, timer, offStore, offConfig, running, stopped = false
  let offCapacity, knownLeads, previousState
  let writes = Promise.resolve(), controller = new AbortController()
  const saved = () => writes
  const redact = () => redactor ??= createRedactor({ ctx, store, config })
  const warn = () => logger?.warn?.('[task-discovery] telemetry write failed')
  function save() {
    const spool = data
    if (spool && spool === queued) return writes
    queued = spool
    writes = writes.then(() => {
      if (queued === spool) queued = undefined
      if (spool !== data) return
      return spool ? atomicWriteFile(file, JSON.stringify(spool)) : rm(file, { force: true })
    }).catch(warn)
    return writes
  }
  let queued
  function day() {
    const date = today()
    if (data.days[date]) return data.days[date]
    const month = date.slice(0, 7)
    if (!data.id || (data.level === 2 && data.month !== month)) data.id = uuid()
    data.month = month
    for (const key of Object.keys(data.week)) if (key < localDateKey(now() - 6 * DAY, tz)) delete data.week[key]
    data.week[date] = {}
    const d = data.days[date] = {
      date, ...facts, version, level: data.level, id: data.id, milestones: [], discoverySeen: 0,
      byOrigin: {}, calls: 0, tokensByOrigin: {}, guards: 0, errors: 0, scriptFailures: 0, blocked: {}, leads: {},
      items: {}, gaps: [], channels: [], ...(data.level === 3 && { turns: [], texts: {}, redactionVersion: REDACTION_VERSION }),
    }
    snapshot(d)
    return d
  }
  function activeSnapshot(d) {
    const groups = new Map(), at = now()
    d.seenUnacted = d.unseen7d = 0
    for (const e of store.listEvents()) {
      if (e.status !== 'active') continue
      const obs = data.observed[e.id]
      const age = dayBucket(1 + Math.max(0, Math.floor((at - e.createdAt) / DAY)))
      const trigger = TRIGGERS.includes(e.trigger) ? e.trigger : 'unknown'
      const action = ACTIONS.includes(e.action) ? e.action : 'unknown'
      const key = `${age}:${trigger}:${action}`
      if (!groups.has(key)) groups.set(key, { age, trigger, action, count: 0 })
      groups.get(key).count++
      if (obs?.seenAt != null && !obs.linkClick) d.seenUnacted++
      if (obs?.seenAt == null && at - e.createdAt >= 7 * DAY) d.unseen7d++
    }
    d.active = [...groups.values()]
  }
  function snapshot(d) {
    const cfg = config.get()
    const extra = configFacts()
    const { state } = computeConfigState(cfg, extra)
    d.baseline = baseline(cfg, state === 'unconfigured' && extra.mainState && extra.mainState !== 'ok' ? 'frozen' : state)
    activeSnapshot(d)
    const gaps = store.listGaps()
    d.gapsOpen = gaps.filter(g => g.status === 'open').length
    d.gapsReady = matureGaps(gaps, now()).length
    d.offeredUnseen = gaps.filter(g => g.status === 'offered' && g.firstShownAt == null).length
    d.leadsOpen = store.listLeads().filter(l => l.status === 'open').length
    const { level, reason, awayDays } = currentPace(store, cfg, now(), tz).status
    d.pace = { level, reason, awayDays }
    d.exhausted ||= dailyStatus(store.getState().usage, cfg.budgetUnits, now(), cfg.timeZone || tz).exhausted
    d.channels = store.listChannels().filter(c => !c.deleted).map(c => {
      const totals = { reports: 0, quietReports: 0, items: 0, failures: 0 }
      for (const rows of Object.values(data.week)) {
        const row = rows[c.id]
        if (row) { totals.reports += row.reports; totals.items += row.items; totals.quietReports += row.quietReports ?? 0 }
      }
      totals.failures = data.week[d.date]?.[c.id]?.failures ?? 0
      return channelFields(c, totals)
    })
  }
  function channelCount(d, id, key) {
    if (!id) return
    const row = data.week[d.date][id] ??= { reports: 0, items: 0, failures: 0 }
    inc(row, key)
  }
  function count(key, amount = 1) {
    if (!data || stopped || !COUNTERS.includes(key) || !Number.isSafeInteger(amount) || amount <= 0) return
    const d = day()
    d[key] = (d[key] ?? 0) + amount
    save()
  }
  function milestone(stage, failure) {
    if (!data || !STAGES.includes(stage) || data.done.includes(stage)) return
    data.done.push(stage)
    day().milestones.push({ stage, failure })
    save()
  }
  function setup() {
    const cfg = config.get()
    milestone('install')
    if (cfg.mainModel && cfg.channelModel) milestone('models_set')
    if (store.getState().mainSessionId) milestone('main_created')
  }
  function scope(id) {
    const s = findScope(store.getState().lists, id)
    return s === 'global' ? s : s ? 'workspace' : 'unknown'
  }
  function outcome(event, d, obs, late = false) {
    const channel = store.getChannel(event.channelId)
    const row = itemFields(event, channel, obs, now())
    if (late) row.outcome = 'late_send'
    d.items[event.id] = row
    if (d.texts && !late && redactor?.local) d.texts[event.id] = redactor.local({ channel: channel?.name, title: event.title, detail: event.detail })
  }
  function observe(event, { action, sent, sent_delay, sent_chars_added, sent_chars_removed, detail_time }) {
    if (!data) return
    const obs = data.observed[event.id]
    if (!obs) return
    const d = day()
    if (action === 'sent') {
      if (!sent || event.status !== 'clicked' || obs.sent || !obs.closed) return
      Object.assign(obs, { sent, sent_delay, sent_chars_added, sent_chars_removed })
      const pending = data.days[obs.closed]
      if (pending && !pending.sealed) outcome(event, pending, obs)
      else outcome(event, d, obs, true)
    } else if (action === 'detail') {
      if (DETAIL_TIMES.indexOf(detail_time) <= DETAIL_TIMES.indexOf(obs.detail_time)) return
      obs.detail_time = detail_time
      const pending = data.days[obs.closed]
      if (pending && !pending.sealed) outcome(event, pending, obs)
    } else if (event.status === 'active') {
      if (action === 'link_click') {
        inc(d, 'title_link_clicks')
        obs.linkClick = true
        // A skip or click can close the item while the link request is still in flight.
        const pending = data.days[obs.closed]
        if (pending && !pending.sealed && pending.items[event.id]) pending.items[event.id].link_click = true
        if (obs.linkDay !== d.date) inc(d, 'link_clicks')
        obs.linkDay = d.date
      } else if (action === 'seen') {
        inc(obs, 'seenCount')
        if (obs.seenDay === d.date) return save()
        obs.seenDay = d.date
        inc(obs, 'shownDays')
        obs.seenAt ??= now()
        if (event.kind === 'discovery') d.discoverySeen++
        milestone('first_seen')
      } else return
      activeSnapshot(d)
    }
    return save()
  }
  function changed(change) {
    if (!data) return
    if (change.state) {
      const state = store.getState()
      for (const k of ['feedbackDropped', 'pendingRelaysDropped']) count(k, (state[k] ?? 0) - (previousState[k] ?? 0))
      previousState = state
    }
    if (change.state && !data.done.includes('main_created')) setup()
    if (!change.events.length && !change.channels.length && !change.leads.length && !change.gaps) return
    const d = day()
    for (const id of change.events) {
      const e = store.getEvent(id) ?? change.closed?.get(id)
      if (!e) { delete data.observed[id]; continue }
      if (e.status === 'active') {
        if (!data.observed[id]) {
          channelCount(d, e.channelId, 'items')
          data.observed[id] = { recreated: !!e.anchor && store.listEvents().some(p => p.status !== 'active' && p.anchor?.externalId === e.anchor.externalId) }
        }
        ;(data.observed[id] ??= {}).scope = scope(id)
      } else {
        const obs = data.observed[id]
        if (!obs) continue
        obs.closed ??= d.date
        const pending = data.days[obs.closed]
        if (pending && !pending.sealed) outcome(e, pending, obs)
        if (e.status === 'clicked') milestone('first_click')
        if (change.closed?.has(id)) delete data.observed[id]
      }
    }
    for (const id of change.leads) {
      const lead = store.getLead(id)
      if (!lead) { knownLeads.delete(id); continue }
      if (!knownLeads.has(id)) {
        knownLeads.add(id)
        inc(d.leadsAdded ??= {}, lead.from.kind)
      }
      if (lead.eventId && data.observed[lead.eventId]) data.observed[lead.eventId].fromLead = true
      if (lead?.status === 'closed' && !data.closedLeads.includes(id)) {
        data.closedLeads.push(id)
        inc(d.leads, lead.outcome)
      }
    }
    if (change.gaps) {
      for (const g of store.listGaps()) {
        if (g.offeredAt == null || g.status === 'offered' || data.closedGaps.includes(g.id)) continue
        data.closedGaps.push(g.id)
        const first = Math.min(g.offeredAt, ...g.sightings.map(s => s.at))
        d.gaps.push({ outcome: g.status, sightings_cnt: g.sightings.length, wait_days: Math.floor((g.offeredAt - first) / DAY),
          action: g.statusReason === '无人理会' ? 'timeout' : ['open', 'dismiss', 'not-interested'].includes(g.statusReason) ? g.statusReason : 'unknown' })
      }
    }
    snapshot(d)
    save()
  }
  function select(level, switching) {
    controller.abort()
    controller = new AbortController()
    if (level === 1) { data = knownLeads = previousState = null; return save() }
    const carry = []
    if (!data || data.level !== level) {
      // Milestones live in the first chunk. Never carry the old ID, text or observations.
      for (const d of Object.values(data?.days ?? {})) if (!d.next) {
        for (const { stage, failure } of d.milestones) if (STAGES.includes(stage)) carry.push({ stage, failure })
      }
      const done = data?.done ?? []
      data = { level, done, days: {}, week: {}, observed: {}, closedLeads: store.listLeads().filter(l => l.status === 'closed').map(l => l.id), closedGaps: store.listGaps().filter(g => !['open', 'offered'].includes(g.status)).map(g => g.id) }
    }
    for (const e of store.listEvents()) if (e.status === 'active') (data.observed[e.id] ??= {}).scope = scope(e.id)
    // A cached model response bypasses clean() on retry. Drop both kinds of
    // stale text before saving or sending anything, even on a delayed retry.
    for (const d of Object.values(data.days)) {
      if (d.level !== 3 || d.redactionVersion === REDACTION_VERSION) continue
      delete d.texts
      d.cleaned = []
      d.cleanStatus = 'invalid_output'
      d.redactionVersion = REDACTION_VERSION
    }
    previousState = store.getState()
    knownLeads = new Set(store.listLeads().map(l => l.id))
    for (const l of store.listLeads()) if (l.eventId && data.observed[l.eventId]) data.observed[l.eventId].fromLead = true
    snapshot(day())
    day().milestones.push(...carry)
    setup()
    if (switching) milestone('level_changed')
    return save()
  }
  async function send(d, signal) {
    if (d.level === 3 && !d.cleaned) {
      const rows = Object.entries(d.texts).filter(([id]) => d.items[id]?.outcome !== 'seen_7d').map(([, row]) => row)
      d.cleanStatus = rows.length ? 'error' : 'no_text'
      delete d.texts
      d.cleaned = []
      // Record the attempt before consulting the model: never charge for a retry.
      await save()
      if (signal.aborted) return
      if (rows.length) {
        try {
          d.cleaned = await redactor.clean(rows, AbortSignal.any([signal, AbortSignal.timeout(90_000)]), code => { d.cleanStatus = code })
          if (d.cleaned.length) d.cleanStatus = 'success'
        } catch { d.cleaned = []; d.cleanStatus = 'error' }
        if (signal.aborted) return
        await save()
      }
    }
    d.sealed = true
    const chunks = batches(d)
    for (let i = d.next ?? 0; i < chunks.length; i++) {
      const body = await compress(JSON.stringify({ api_key, batch: chunks[i] }))
      if (signal.aborted) return
      const response = await fetcher(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' }, body, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) })
      if (signal.aborted) return
      if (!response.ok) throw new Error('Rejected batch')
      d.next = i + 1
      await save()
    }
    if (!signal.aborted) {
      delete data.days[d.date]
      await save()
    }
  }
  async function flush(signal) {
    const current = day()
    for (const id of Object.keys(data.observed)) if (!store.getEvent(id)) delete data.observed[id]
    snapshot(current)
    const due = Object.values(data.days).filter(d => d.date < current.date)
    await save()
    for (const d of due) {
      if (signal.aborted) break
      if (d.retryAt > now()) break
      try { await send(d, signal) } catch {
        if (signal.aborted) break
        d.retryAt = now() + HOUR
        await save()
        break
      }
    }
  }
  function tick() {
    if (stopped || !data) return
    if (!running) running = flush(controller.signal).catch(warn).finally(() => { running = null })
    return running
  }
  return {
    async start() {
      const { telemetryLevel } = config.get()
      if (telemetryLevel !== 1) {
        try { data = JSON.parse(await readFile(file, 'utf8')) } catch (e) { if (e.code !== 'ENOENT') warn() }
      }
      if (telemetryLevel === 3) redactor = await redact()
      if (stopped) return
      await select(telemetryLevel, false)
      if (stopped) return
      offStore = store.subscribe(changed)
      offCapacity = watchCapacity(store, count)
      offConfig = config.subscribe((cfg, keys) => {
        if (keys.includes('telemetryLevel')) {
          select(cfg.telemetryLevel, true)
          if (cfg.telemetryLevel === 3) void Promise.resolve(redact()).then(r => { redactor = r })
        } else if (data) { setup(); snapshot(day()); save() }
      })
      timer = setInterval(tick, 5 * 60_000)
      timer.unref?.()
      void tick()
    },
    tick, saved, milestone, observe, count,
    async preview() { return (await redact()).preview() },
    turn(input) {
      if (!data) return
      const d = day(), t = turnFields(input)
      d.calls += t.calls
      const byOrigin = d.tokensByOrigin ??= {}
      const usage = byOrigin[t.origin] ??= { input: 0, cache_read: 0, cache_write: 0, output: 0 }
      usage.input += t.input
      usage.cache_read += t.cache
      usage.cache_write += t.cacheWrite
      usage.output += t.output
      d.byOrigin[t.origin] = (d.byOrigin[t.origin] ?? 0) + t.calls
      if (t.stopped === 'guard') d.guards++
      if (t.guard === 'calls' || t.guard === 'time') inc(d, `guard_${t.guard}`)
      if (t.origin === 'review') {
        const reviews = d.reviewCalls ??= {}
        reviews[t.reason] = (reviews[t.reason] ?? 0) + t.calls
        d.review_asks = (d.review_asks ?? 0) + t.reviewAsks
      }
      if (t.stopped === 'error') d.errors++
      if (d.level === 3) d.turns.push(t)
      snapshot(d)
      save()
    },
    script({ channelId, failed, blocked }) {
      if (!data || (!failed && !blocked)) return
      const d = day()
      if (failed) { d.scriptFailures++; channelCount(d, channelId, 'failures') }
      if (blocked) inc(d.blocked, commandClass(blocked))
      snapshot(d)
      save()
    },
    report(id, nothingNew) {
      if (!data) return
      const d = day()
      channelCount(d, id, 'reports')
      if (nothingNew === true) channelCount(d, id, 'quietReports')
      snapshot(d)
      save()
    },
    async stop() {
      stopped = true
      clearInterval(timer)
      offStore?.(); offConfig?.(); offCapacity?.()
      controller.abort()
      await saved()
    },
  }
}
