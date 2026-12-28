// Config service: read all, partial update, change subscription. The backend
// is replaceable; today it stores values in the plugin store, later it may be
// the DSH plugin Config (schemastery + configEditor).

import { applyConfigPatch, normalizeConfig } from './core/config-schema.js'

/** @typedef {import('./core/types.js').TdConfig} TdConfig */
/** @typedef {import('./store.js').Store} Store */

/**
 * @typedef {object} ConfigBackend
 * @property {()=>unknown} read raw stored values
 * @property {(next:TdConfig, meta:{actor:'ui'|'main-agent'|'system', turnSource:'user'|'report'|'feedback'|'discovery'|'schedule'|null, changed:string[]})=>Promise<void>} write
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
        tx.setConfig({ ...next })
        if (next.investigationsPerDay === 0) {
          tx.state.catchUp = null
          tx.state.awayReports = []
        }
        tx.log({ actor: meta.actor, turnSource: meta.turnSource, target: 'config', targetId: 'config', action: 'update', summary: `changed ${meta.changed.join(', ')}` })
      }),
    subscribe: (fn) => store.subscribe((change) => {
      if (change.config) fn()
    }),
  }
}

/**
 * @param {{backend:ConfigBackend, logger?:{warn?:(...a:unknown[])=>void}}} opts
 */
export function createConfigService({ backend, logger }) {
  /** @type {TdConfig|null} */
  let cache = null
  /** @type {Set<(config:TdConfig, changed:string[])=>void>} */
  const listeners = new Set()

  const load = () => {
    const { config, dropped } = normalizeConfig(backend.read())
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
    async update(patch, { actor = 'ui', turnSource = null } = {}) {
      const res = applyConfigPatch(patch, this.get())
      if (!res.ok) throw new ConfigValidationError(res.errors)
      if (res.changed.length) await backend.write(res.config, { actor, turnSource, changed: res.changed })
      cache = load()
      return { config: cache, changed: res.changed }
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
