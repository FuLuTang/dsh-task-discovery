// Model catalog: the same list the GUI model picker shows
// (modelController.catalog on DSH 0.3, sessionController.modelCatalog before), cached briefly so availability checks can
// stay synchronous.

export const CATALOG_TTL_MS = 60_000

/** @typedef {{provider:string, model:string, label:string, reasoningEfforts:string[]}} CatalogEntry */
/** @typedef {import('./core/types.js').TdModelRef} TdModelRef */

/** @param {TdModelRef|null|undefined} current @param {TdModelRef} next */
export function sameModel(current, next) {
  return current?.provider === next.provider && current.model === next.model && current.reasoningEffort === next.reasoningEffort
}

/**
 * Preserve provider-defined effort IDs and their display order.
 * @param {unknown} catalog
 * @returns {CatalogEntry[]}
 */
export function flattenCatalog(catalog) {
  /** @type {CatalogEntry[]} */
  const out = []
  const groups = /** @type {any} */ (catalog)?.groups
  if (!Array.isArray(groups)) return out
  for (const g of groups) {
    if (!g || typeof g.id !== 'string' || !Array.isArray(g.models)) continue
    for (const m of g.models) {
      if (!m || typeof m.id !== 'string') continue
      const efforts = m.reasoning?.efforts
      const reasoningEfforts = []
      if (Array.isArray(efforts)) for (const e of efforts) {
        if (typeof e?.id === 'string' && e.id.trim()) reasoningEfforts.push(e.id)
      }
      out.push({ provider: g.id, model: m.id, label: `${g.name || g.id} / ${m.name || m.id}`, reasoningEfforts })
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
 * @param {{getCatalog:()=>Promise<any>, logger:{warn?:Function}, now?:()=>number}} deps
 */
export function createModelCatalog({ getCatalog, logger, now = Date.now }) {
  /** @type {{at:number, models:CatalogEntry[], failed:Set<string>}|null} */
  let cache = null
  /** @type {Promise<CatalogEntry[]>|null} */
  let inflight = null

  async function load() {
    const catalog = await getCatalog()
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
     * @param {TdModelRef} sel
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
      return cache.models.some((m) => m.provider === sel.provider && m.model === sel.model
        && (sel.reasoningEffort === undefined || m.reasoningEfforts.includes(sel.reasoningEffort)))
    },
    loaded: () => cache !== null,
  }
}
