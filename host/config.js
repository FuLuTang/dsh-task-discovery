// Config service: read all, partial update, change subscription. The backend
// is replaceable; today it stores values in the plugin store, later it may be
// the DSH plugin Config (schemastery + configEditor).

import { applyConfigPatch, normalizeConfig } from './core/config-schema.js'
import { defaultTelemetryLevel } from './core/telemetry-default.js'
import { changeUsageZone, systemTzOffset } from './core/budget.js'

/** @typedef {import('./core/types.js').TdConfig} TdConfig */
/** @typedef {import('./store.js').Store} Store */

/**
 * @typedef {object} ConfigBackend
 * @property {()=>unknown} read raw stored values
 * @property {(next:TdConfig, meta:{actor:'ui'|'main-agent'|'system', turnSource:'user'|'report'|'feedback'|'discovery'|'schedule'|null, changed:string[], initialization?:boolean})=>Promise<void>} write
 * @property {(fn:()=>void)=>()=>void} subscribe called after any external or own change
 */

export class ConfigValidationError extends Error {
  /** @param {{key:string, reason:string}[]} errors */
  constructor(errors) {
    super(`Invalid config: ${errors.map((e) => `${e.key || '(body)'}: ${e.reason}`).join('; ')}`)
    this.name = 'ConfigValidationError'
    this.code = 'invalid-config'
    this.errors = errors
  }
}

/**
 * Backend that keeps config in the store and logs each change.
 * @param {Store} store
 * @returns {ConfigBackend}
 */
export function storeConfigBackend(store) {
  return {
    read: () => store.getConfigRaw(),
    write: (next, meta) =>
      store.transact((tx) => {
        const previous = tx.getConfig()?.timeZone
        if (meta.changed.includes('timeZone') && previous !== next.timeZone) {
          changeUsageZone(tx.state, tx.now, previous || systemTzOffset, next.timeZone || systemTzOffset)
        }
        tx.setConfig({ ...next })
        if (next.investigationsPerDay === 0) {
          tx.state.catchUp = null
          tx.state.awayReports = []
        }
        if (!meta.initialization) tx.log({ actor: meta.actor, turnSource: meta.turnSource, target: 'config', targetId: 'config', action: 'update', summary: `changed ${meta.changed.join(', ')}` })
      }, { silent: meta.initialization }),
    subscribe: (fn) => store.subscribe((change) => {
      if (change.config) fn()
    }),
  }
}

/**
 * @param {{backend:ConfigBackend, logger?:{warn?:(...a:unknown[])=>void}, telemetryDefault?:()=>1|2}} opts
 */
export function createConfigService({ backend, logger, telemetryDefault = defaultTelemetryLevel }) {
  /** @type {TdConfig|null} */
  let cache = null
  /** @type {Promise<void>|null} */
  let pendingDefaultWrite = null
  /** @type {Promise<void>} */
  let updateTail = Promise.resolve()
  /** @type {Set<(config:TdConfig, changed:string[])=>void>} */
  const listeners = new Set()

  const load = () => {
    const raw = backend.read()
    const { config, dropped } = normalizeConfig(raw)
    const initTelemetry = !raw || typeof raw !== 'object' || ![1, 2, 3].includes(raw.telemetryLevel)
    if (initTelemetry) {
      config.telemetryLevel = telemetryDefault()
      config.telemetryUserSet = false
    }
    const migrate = raw && Object.hasOwn(raw, 'budgetDaily')
    if (initTelemetry || migrate) {
      const changed = [...(initTelemetry ? ['telemetryLevel', 'telemetryUserSet'] : []), ...(migrate ? ['budgetUnits'] : [])]
      pendingDefaultWrite = backend.write(Object.freeze(config), { actor: 'system', turnSource: null, changed, initialization: true }).catch((err) => {
        logger?.warn?.(`[task-discovery] initial configuration could not be saved: ${err?.message ?? err}`)
      })
    }
    if (dropped.length) logger?.warn?.(`[task-discovery] ignored invalid stored config: ${dropped.map((d) => `${d.key}: ${d.reason}`).join('; ')}`)
    return Object.freeze(config)
  }

  const unsubscribe = backend.subscribe(() => {
    const prev = cache
    cache = load()
    const changed = prev ? Object.keys(cache).filter((k) => JSON.stringify(/** @type {any} */ (prev)[k]) !== JSON.stringify(/** @type {any} */ (cache)[k])) : Object.keys(cache)
    if (!changed.length) return
    for (const fn of listeners) {
      try {
        fn(/** @type {TdConfig} */ (cache), changed)
      } catch {
        /* ignore listener errors */
      }
    }
  })

  return {
    /** @returns {TdConfig} complete, normalized, frozen */
    get() {
      if (!cache) cache = load()
      return cache
    },
    /**
     * Validate and apply a partial update. Rejects the whole patch on any
     * invalid key (ConfigValidationError).
     * @param {unknown} patch
     * @param {{actor?:'ui'|'main-agent'|'system', turnSource?:'user'|'report'|'feedback'|'discovery'|'schedule'|null}} [meta]
     * @returns {Promise<{config:TdConfig, changed:string[]}>}
     */
    update(patch, { actor = 'ui', turnSource = null } = {}) {
      const run = async () => {
        this.get()
        await pendingDefaultWrite
        pendingDefaultWrite = null
        const res = applyConfigPatch(patch, this.get(), { actor })
        if (actor === 'ui' && res.ok && !res.config.telemetryUserSet && Object.hasOwn(patch, 'telemetryLevel')) {
          res.config.telemetryUserSet = true
          if (!res.changed.includes('telemetryUserSet')) res.changed.push('telemetryUserSet')
        }
        if (!res.ok) throw new ConfigValidationError(res.errors)
        if (res.changed.length) await backend.write(res.config, { actor, turnSource, changed: res.changed })
        cache = load()
        return { config: cache, changed: res.changed }
      }
      const result = updateTail.then(run, run)
      updateTail = result.then(() => {}, () => {})
      return result
    },
    /** @param {(config:TdConfig, changed:string[])=>void} fn */
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    close() {
      unsubscribe()
      listeners.clear()
    },
  }
}

/** @typedef {ReturnType<typeof createConfigService>} ConfigService */
