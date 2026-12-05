// Model catalog: the same list the GUI model picker shows
// (sessionController.modelCatalog), cached briefly so availability checks can
// stay synchronous.

export const CATALOG_TTL_MS = 60_000

/**
 * Flatten a modelCatalog() value into {provider, model, label}[].
 * @param {unknown} catalog
 * @returns {{provider:string, model:string, label:string}[]}
 */
export function flattenCatalog(catalog) {
  /** @type {{provider:string, model:string, label:string}[]} */
  const out = []
  const groups = /** @type {any} */ (catalog)?.groups
  if (!Array.isArray(groups)) return out
  for (const g of groups) {
    if (!g || typeof g.id !== 'string' || !Array.isArray(g.models)) continue
    for (const m of g.models) {
      if (!m || typeof m.id !== 'string') continue
      out.push({ provider: g.id, model: m.id, label: `${g.name || g.id} / ${m.name || m.id}` })
    }
  }
  return out
}

/**
 * Providers whose model listing failed in a catalog value.
 * @param {unknown} catalog
 * @returns {Set<string>}
 */
export function failedProviders(catalog) {
  const f = /** @type {any} */ (catalog)?.failures
  const out = new Set()
  if (Array.isArray(f)) for (const x of f) if (typeof x?.provider === 'string') out.add(x.provider); else if (typeof x?.id === 'string') out.add(x.id)
  return out
}

/**
 * @param {{getSessionController:()=>any, logger:{warn?:Function}, now?:()=>number}} deps
 */
export function createModelCatalog({ getSessionController, logger, now = Date.now }) {
  /** @type {{at:number, models:{provider:string, model:string, label:string}[], failed:Set<string>}|null} */
  let cache = null
  /** @type {Promise<{provider:string, model:string, label:string}[]>|null} */
  let inflight = null

  async function load() {
    const sc = getSessionController()
    if (!sc || typeof sc.modelCatalog !== 'function') throw new Error('The model catalog is not available.')
    const catalog = await sc.modelCatalog()
    const models = flattenCatalog(catalog)
    cache = { at: now(), models, failed: failedProviders(catalog) }
    return models
  }

  return {
    /** @param {{fresh?:boolean}} [opts] */
    async list({ fresh = false } = {}) {
      if (!fresh && cache && now() - cache.at < CATALOG_TTL_MS) return cache.models
      inflight ??= load().finally(() => {
        inflight = null
      })
      return inflight
    },
    /** Refresh in the background (never throws). */
    refresh() {
      this.list({ fresh: true }).catch((err) => logger.warn?.(`[task-discovery] model catalog failed: ${err?.message ?? err}`))
    },
    /**
     * Synchronous availability from the cached catalog. Unknown (never loaded)
     * counts as available; a stale cache triggers a background refresh.
     * @param {{provider:string, model:string}} sel
     */
    isAvailable(sel) {
      if (!sel) return false
      if (!cache) {
        this.refresh()
        return true
      }
      if (now() - cache.at >= CATALOG_TTL_MS) this.refresh()
      // A provider whose listing failed is unknown, not unavailable.
      if (cache.failed.has(sel.provider)) return true
      return cache.models.some((m) => m.provider === sel.provider && m.model === sel.model)
    },
    loaded: () => cache !== null,
  }
}
