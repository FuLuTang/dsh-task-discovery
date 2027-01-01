// plugins.bundle.config entry for dsh-task-discovery: the management page.
//
// Keep live results beside the settings that affect them.

import { ErrorBoundary } from '../ui/ErrorBoundary.jsx'
import { Button } from './controls/basic.jsx'
import { useCallback, useMemo, useState } from 'react'
import { adminApi } from './api.js'
import { adminView } from './compatibility.js'
import { AdminContext } from './context.js'
import { errorText, useResource } from './hooks.js'
import { useConfirm } from './controls/ConfirmDialog.jsx'
import { Banner } from './sections/Banner.jsx'
import { Settings } from './sections/Settings.jsx'
import { Overview } from './sections/Overview.jsx'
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
  const config = useResource(adminApi.config, { rev })
  const queue = useResource(adminApi.queue, { rev })
  const [selected, setTab] = useState('general')
  const { compatible, restart, tabs, tab } = adminView(status.data, selected)
  const usage = useResource(adminApi.usage, { rev, enabled: compatible })
  const [revealChannels, setRevealChannels] = useState(0)

  const problems = status.data?.problems
  // REVISION-4: the main conversation is not usable → the plugin is frozen (no scripts, no wakes).
  const frozen = status.data?.frozen === true || (status.data?.main?.state !== undefined && status.data.main.state !== 'ok')
  const env = useMemo(() => ({ t, localeId, rev, Portal, confirm, err, actions, preview, badges, problems, frozen, compatible }), [t, localeId, rev, Portal, confirm, err, actions, preview, badges, problems, frozen, compatible])

  // The bundle page only asks for 'page'; a summary is one line in case another owner asks.
  if (view === 'summary') return <span>{t('admin.summary')}</span>

  const state = status.data?.state
  const setup = state === 'unconfigured'
  // First use: until the main conversation exists, only the two-step path is open.
  const firstUse = status.data?.main ? status.data.main.state === 'never-created' : setup

  return (
    <AdminContext.Provider value={env}>
      <div className="tda-page" data-setup={setup ? 'true' : undefined} data-first-use={firstUse ? 'true' : undefined}>
        {restart && <div className="tda-banner" data-kind="setup" role="status">{t('admin.restart')}</div>}
        <div className="tda-split">
          <aside className="tda-overview" aria-label={t('overview.title')}>
            <Banner status={status} usage={compatible ? usage : null} onRevealChannels={() => { setTab('channels'); setRevealChannels(n => n + 1) }} />
            {!firstUse && status.data ? <Overview compatible={compatible} data={status.data} cfg={config.data} queue={queue} showQueue={() => setTab('activity')} /> : null}
          </aside>
          {status.data || status.status === 'error' ? (
            <div className="tda-topics">
              <nav className="tda-tabs" aria-label={t('settings.title')}>
                {tabs.map(key => (
                  <button type="button" key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{t(key === 'usage' ? 'usage.title' : `tabs.${key}`)}</button>
                ))}
              </nav>
              {tab === 'general' || tab === 'advanced' ? (
                <Settings compatible={compatible} firstUse={firstUse} status={status} config={config} advanced={tab === 'advanced'} onConfigChanged={() => { status.reload(); if (compatible) usage.reload() }}>
                  {compatible && !firstUse && <Usage usage={usage} onOpen={() => setTab('usage')} />}
                </Settings>
              ) : null}
              {tab === 'channels' ? <Channels defaultOpen reveal={revealChannels} queue={queue} /> : null}
              {tab === 'activity' ? <><Queue defaultOpen queue={queue} /><Workspaces defaultOpen={false} /></> : null}
              {tab === 'usage' ? <Usage usage={usage} /> : null}
              {tab === 'advanced' ? <><CliRules defaultOpen={false} /><ChangeLog defaultOpen={false} /></> : null}
            </div>
          ) : <div className="tda-skeleton" aria-hidden="true"><i /><i /><i /><i /></div>}
        </div>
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
