// Notice bar shown on the new-conversation page while the plugin is unconfigured or broken:
// [icon] sentence ............................................. [Set up]
//   unconfigured (models):  "Set up the plugin to enable task discovery"
//   main never created:     "One step left: create the main conversation"
//   main archived / workspace deleted / log gone: the reason
//   error:                  "Task discovery error: <reason>"
// The button opens the plugin settings, as the link did before.

import { useEffect, useState } from 'react'
import { apiRequest } from '../api/http.js'
import { describeProblems } from '../i18n/problems.js'
import { Icon } from '../ui/Icon.jsx'
import { mainHintKey } from './main-hint.js'

// /items does not carry the main conversation's state; read it from /status once per rev.
let mainStateCache = { rev: null, promise: null }
function loadMainState(rev) {
  if (mainStateCache.rev !== rev || !mainStateCache.promise) {
    mainStateCache = {
      rev,
      promise: apiRequest('GET', 'status').then(s => (s?.main && typeof s.main.state === 'string' ? s.main.state : null), () => null),
    }
  }
  return mainStateCache.promise
}

export function ConfigHint({ state, problems, t, openConfig, rev }) {
  const error = state === 'error'
  const codes = new Set((problems ?? []).map(p => p.code))
  // Models are set but the main conversation is gone (archived, workspace deleted, never created).
  const mainMissing = !error && codes.has('main-missing') && !codes.has('no-main-model') && !codes.has('no-channel-model')
  const [mainState, setMainState] = useState(null)
  useEffect(() => {
    if (!mainMissing) return undefined
    let live = true
    void loadMainState(rev ?? 0).then((value) => { if (live) setMainState(value) })
    return () => { live = false }
  }, [mainMissing, rev])

  let lead
  if (error) {
    lead = t('hint.error', { reason: describeProblems(problems, t) || t('problem.unknown') })
  } else if (mainMissing) {
    const key = mainHintKey(mainState)
    // The generic sentence of the old link ended in "go to"; the bar has its own full sentence.
    lead = t(key === 'hint.mainMissing' ? 'hint.bar.mainMissing' : key)
  } else {
    lead = t('hint.bar.lead')
  }

  return (
    <div className="tdx-hint" data-state={state} role="status">
      <Icon name={error ? 'triangle-alert' : 'settings'} size={16} plain className="tdx-hint-icon" />
      <span className="tdx-hint-text">{lead}</span>
      <button type="button" className="tdx-hint-action" onClick={openConfig}>{t('hint.button')}</button>
    </div>
  )
}
