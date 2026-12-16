// plugins.bundle.config entry for dsh-task-discovery: the management page.
//
// Order (most important first): status banner → settings (models on top) → channels →
// usage → queue & history → workspaces → change log. Settings start open only while the
// plugin is unconfigured or failing; then everything else but the model choice is folded.

import { ErrorBoundary } from '../ui/ErrorBoundary.jsx'
import { Button } from './controls/basic.jsx'
import { useCallback, useMemo, useState } from 'react'
import { adminApi } from './api.js'
import { AdminContext } from './context.js'
import { errorText, useResource } from './hooks.js'
import { useConfirm } from './controls/ConfirmDialog.jsx'
import { Banner } from './sections/Banner.jsx'
import { Settings } from './sections/Settings.jsx'
import { Channels } from './sections/Channels.jsx'
import { CliRules } from './sections/CliRules.jsx'
import { Usage } from './sections/Usage.jsx'
import { Queue } from './sections/Queue.jsx'
import { Workspaces } from './sections/Workspaces.jsx'
import { ChangeLog } from './sections/ChangeLog.jsx'

const selectSelf = s => s

export function AdminPage(props) {
  const { t, view, useRev, useLocaleId, usePreview, useBadges, useDocumentPortal, actions } = props
  const rev = useRev(selectSelf)
  const localeId = useLocaleId(selectSelf)
  const preview = typeof usePreview === 'function' ? !!usePreview(selectSelf) : false
  const badges = typeof useBadges === 'function' ? !!useBadges(selectSelf) : true
  const Portal = typeof useDocumentPortal === 'function' ? useDocumentPortal() : null
  const [confirmElement, confirm] = useConfirm(Portal)
  const err = useCallback(error => errorText(error, t), [t])

  const status = useResource(adminApi.status, { rev })
  const [revealChannels, setRevealChannels] = useState(0)

  const problems = status.data?.problems
  // REVISION-4: the main conversation is not usable → the plugin is frozen (no scripts, no wakes).
  const frozen = status.data?.frozen === true || (status.data?.main?.state !== undefined && status.data.main.state !== 'ok')
  const env = useMemo(() => ({ t, localeId, rev, Portal, confirm, err, actions, preview, badges, problems, frozen }), [t, localeId, rev, Portal, confirm, err, actions, preview, badges, problems, frozen])

  // The bundle page only asks for 'page'; a summary is one line in case another owner asks.
  if (view === 'summary') return <span>{t('admin.summary')}</span>

  const state = status.data?.state
  const setup = state === 'unconfigured'
  // First use: until the main conversation exists, only the two-step path is open.
  const firstUse = status.data?.main ? status.data.main.state === 'never-created' : setup
  const needsSettings = setup || firstUse || state === 'error'

  return (
    <AdminContext.Provider value={env}>
      <div className="tda-page" data-setup={setup ? 'true' : undefined} data-first-use={firstUse ? 'true' : undefined}>
        {/* Preview layout on: its own full-width bar, outside the status card (0.3 review). */}
        {preview ? (
          <div className="tda-preview-bar" role="note">
            <span>{t('preview.bannerNote')}</span>
            <button type="button" className="tda-link" onClick={() => actions.setPreview(false)}>{t('preview.close')}</button>
          </div>
        ) : null}
        <Banner status={status} onRevealChannels={() => setRevealChannels(n => n + 1)} />
        {/* Wait for the first status answer: which sections start open depends on it. */}
        {status.data || status.status === 'error' ? (
          <>
            <Settings setup={setup} firstUse={firstUse} status={status} defaultOpen={needsSettings || status.status === 'error'} onConfigChanged={status.reload} />
            <Channels defaultOpen={!setup && !firstUse} reveal={revealChannels} />
            <CliRules defaultOpen={false} />
            <Usage defaultOpen={!setup && !firstUse} />
            <Queue defaultOpen={false} />
            <Workspaces defaultOpen={false} />
            <ChangeLog defaultOpen={false} />
          </>
        ) : null}
        <p className="tda-credits">
          {t('admin.credits').split(/(\{\w+\})/).map((part, k) => {
            const link = CREDIT_LINKS[part.slice(1, -1)]
            return link ? <a key={k} href={link[1]} target="_blank" rel="noreferrer">{link[0]}</a> : part
          })}
        </p>
      </div>
      {confirmElement}
    </AdminContext.Provider>
  )
}

/** Icon credits (Twemoji is CC BY 4.0: attribution required; see THIRD_PARTY_NOTICES.md). */
const CREDIT_LINKS = {
  twemoji: ['Twemoji', 'https://github.com/jdecked/twemoji'],
  license: ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'],
  simpleicons: ['Simple Icons', 'https://simpleicons.org'],
}

/** Registered component: a render error shows a short notice instead of retiring the entry. */
export function SafeAdminPage(props) {
  return (
    <ErrorBoundary
      label="management page"
      fallback={retry => (
        <div className="tda-page-failed" role="alert">
          <p className="tda-inline-error">{props.t?.('common.pageFailed') ?? 'Something went wrong.'}</p>
          <Button size="sm" onClick={retry}>{props.t?.('common.retry') ?? 'Retry'}</Button>
        </div>
      )}
    >
      <AdminPage {...props} />
    </ErrorBoundary>
  )
}
