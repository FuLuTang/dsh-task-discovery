// Sidebar workspace badges (see badges.js): generated CSS rules in our own <style>. Installed for
// the plugin's lifetime while the "Sidebar badges" switch is on; ctx.effect removes the style
// element and every subscription on unload / hot reload.

import { PACKAGE_NAME } from '../constants.js'
import { apiRequest } from '../api/http.js'
import { countsFromQueue, installSidebarBadges } from './badges.js'

const REV_DEBOUNCE_MS = 500

export function registerSidebarBadges(ctx, shared) {
  ctx.effect(() => {
    if (typeof document === 'undefined' || !document.body) return () => {}
    const loadCounts = async () => {
      const [status, queue] = await Promise.all([apiRequest('GET', 'status'), apiRequest('GET', 'queue')])
      return countsFromQueue(queue, status)
    }
    // Preview samples follow the workspace list order (internal workspaces left out).
    const loadWorkspaceIds = async () => {
      const res = await apiRequest('GET', 'workspaces')
      return (Array.isArray(res?.workspaces) ? res.workspaces : []).filter(w => w && !w.internal && typeof w.id === 'string').map(w => w.id)
    }
    // Refetch on the shared live rev (SSE, or its polling fallback), debounced.
    const subscribeRev = (fn) => {
      let timer = null
      const unsubscribe = shared.store.revSource.subscribe(() => {
        clearTimeout(timer)
        timer = setTimeout(fn, REV_DEBOUNCE_MS)
      })
      return () => { clearTimeout(timer); unsubscribe() }
    }
    // The "Sidebar badges" switch (browser-local, on by default): off removes the whole layer.
    let dispose = null
    const sync = () => {
      const on = shared.badgesSource.getSnapshot()
      if (on && !dispose) {
        try {
          dispose = installSidebarBadges({ loadCounts, loadWorkspaceIds, subscribeRev, preview: shared.previewSource })
        } catch (err) {
          console.debug(`[${PACKAGE_NAME}] sidebar badges unavailable`, err)
        }
      } else if (!on && dispose) {
        dispose()
        dispose = null
      }
    }
    sync()
    const unsubscribe = shared.badgesSource.subscribe(sync)
    return () => {
      unsubscribe()
      dispose?.()
      dispose = null
    }
  }, `${PACKAGE_NAME}: sidebar badges`)
}
