import { API_REVISION } from '../../../host/core/api-revision.js'

// A stale Host needs a restart banner, not a blocking page. Hide revision-dependent
// controls (even an open usage tab) and keep unrelated settings usable.
export function adminView(status, selected) {
  const compatible = status?.api === API_REVISION
  const tabs = compatible ? ['general', 'channels', 'activity', 'usage', 'advanced'] : ['general', 'channels', 'activity', 'advanced']
  return { compatible, restart: !!status && !compatible, tabs, tab: tabs.includes(selected) ? selected : 'general' }
}
