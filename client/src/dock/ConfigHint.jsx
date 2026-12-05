// One-line hint shown on the new-conversation page while the plugin is unconfigured or broken.
//   unconfigured (models):  "To enable task discovery, go to [Plugin settings →]"
//   main never created:     "One step left: create the main conversation · [Go to plugin settings →]"
//   main archived / workspace deleted / log gone: the reason · [Go to plugin settings →]
//   error:                  "Task discovery error: <reason> · [Go to plugin settings →]"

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
  let link
  let separated = true
  if (error) {
    lead = t('hint.error', { reason: describeProblems(problems, t) || t('problem.unknown') })
    link = t('hint.errorLink')
  } else if (mainMissing) {
    const key = mainHintKey(mainState)
    lead = t(key)
    // The generic sentence ends in "go to", so it takes the short link without a separator.
    separated = key !== 'hint.mainMissing'
    link = t(separated ? 'hint.errorLink' : 'hint.link')
  } else {
    lead = t('hint.lead')
    link = t('hint.link')
    separated = false
  }

  return (
    <div className="tdx-hint" data-state={state}>
      <Icon name={error ? 'triangle-alert' : 'settings'} size={14} className="tdx-hint-icon" />
      <span className="tdx-hint-text">
        <span>{lead}</span>
        {separated ? <span className="tdx-hint-sep" aria-hidden="true">·</span> : null}
        <button type="button" className="tdx-hint-link" onClick={openConfig}>{link}</button>
      </span>
    </div>
  )
}
