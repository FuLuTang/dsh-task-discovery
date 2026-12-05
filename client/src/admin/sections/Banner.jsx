// Top status banner: needs setup / error / budget used up / disabled / running normally,
// with "Open main conversation" and "Run a round now".

import { useEffect, useId } from 'react'
import { describeProblems } from '../../i18n/problems.js'
import { Icon } from '../../ui/Icon.jsx'
import { adminApi } from '../api.js'
import { useAdmin } from '../context.js'
import { formatRelative, knownText, tc } from '../format.js'
import { notStartedKey } from '../reasons.js'
import { mainBusy } from '../kickoff.js'
import { useNow, useResource, useSaveState } from '../hooks.js'
import { Button } from '../controls/basic.jsx'

const STATUS_POLL_MS = 60_000

function bannerKind(data) {
  // REVISION-4: models chosen but the bound main conversation is gone → frozen, not "setup".
  const codes = new Set((data?.problems ?? []).map(p => p.code))
  const mainState = data?.main?.state
  if (data && (data.frozen === true || codes.has('main-missing')) && mainState && mainState !== 'ok' && mainState !== 'never-created'
    && !codes.has('no-main-model') && !codes.has('no-channel-model')) return 'frozen'
  if (!data) return null
  if (data.state === 'unconfigured') return 'setup'
  if (data.state === 'error') return 'error'
  if (data.state === 'disabled') return 'disabled'
  if (data.budgetExhausted) return 'budget'
  return 'ok'
}

const ICONS = { setup: 'settings', error: 'triangle-alert', frozen: 'triangle-alert', budget: 'clock', ok: 'square-check' }

/** Power glyph for the "turned off" state (not in the shared Lucide subset). */
function PowerGlyph() {
  return (
    <svg className="tda-banner-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
      <path d="M12 3v9" />
      <path d="M6.4 6.4a8 8 0 1 0 11.2 0" />
    </svg>
  )
}

export function Banner({ status, onRevealChannels }) {
  const { t, localeId, err, actions, rev, preview } = useAdmin()
  const runHintId = useId()
  // Two glanceable facts: today's calls against the limit, and channels that keep failing.
  const usage = useResource(adminApi.usage, { rev })
  const channels = useResource(adminApi.channels, { rev })
  const now = useNow()
  const [openState, runOpen] = useSaveState()
  const [runState, runRound] = useSaveState()

  // Next-round times move without a rev bump; keep them fresh.
  useEffect(() => {
    const timer = setInterval(status.reload, STATUS_POLL_MS)
    return () => clearInterval(timer)
  }, [status.reload])

  if (status.status !== 'ready' && status.data === null) {
    return (
      <div className="tda-banner" data-kind={status.status === 'error' ? 'error' : 'loading'} role="status">
        {status.status === 'error'
          ? <span className="tda-inline-gap">{t('common.loadFailed', { message: err(status.error) })}<button type="button" className="tda-link" onClick={status.reload}>{t('common.retry')}</button></span>
          : <span>{t('common.loading')}</span>}
      </div>
    )
  }

  const data = status.data
  const kind = bannerKind(data)
  const todayData = usage.data?.today
  const today = todayData && Number.isFinite(todayData.calls) && Number.isFinite(todayData.limit)
    ? { calls: todayData.calls, limit: todayData.limit, full: todayData.limit > 0 && todayData.calls >= todayData.limit }
    : null
  const failing = (channels.data?.channels ?? []).filter(c => c.enabled && c.failStreak >= 2).length
  const problems = describeProblems(data.problems ?? [], t)
  // While unconfigured the body already says "choose both models"; list only other problems.
  const SETUP_CODES = ['no-main-model', 'no-channel-model', 'main-missing']
  const extraSetupProblems = describeProblems((data.problems ?? []).filter(p => !SETUP_CODES.includes(p.code)), t)
  const codes = new Set((data.problems ?? []).map(p => p.code))
  const missingModels = codes.has('no-main-model') || codes.has('no-channel-model')
  // Main conversation: only openable when bound and valid (older Hosts send no `main`).
  const main = data.main && typeof data.main === 'object' ? data.main : null
  const mainOk = main ? main.state === 'ok' : true
  let body
  if (kind === 'ok') {
    body = data.lastScriptRoundAt
      ? t('banner.ok.rounds', {
        last: formatRelative(data.lastScriptRoundAt, now, localeId),
        next: data.nextScriptRoundAt ? formatRelative(data.nextScriptRoundAt, now, localeId) : t('common.unknown'),
      })
      : t('banner.ok.never')
    if (data.roundRunning) body = `${body} · ${t('banner.running')}`
    if (mainBusy(data.main)) body = `${body} · ${t('banner.mainBusy')}`
  } else if (kind === 'error') {
    body = problems ? t('banner.error.body', { reason: problems }) : t('problem.unknown')
  } else if (kind === 'frozen') {
    body = t('banner.frozen.body', {
      reason: main ? knownText(t, `main.state.${main.state}`, String(main.state)).replace(/[。.]\s*$/, '') : '',
    })
  } else if (kind === 'setup' && !missingModels && codes.has('main-missing')) {
    body = t('banner.setup.mainNever')
  } else {
    body = t(`banner.${kind}.body`)
  }

  const openMain = () => runOpen(async () => {
    let res
    try {
      res = await adminApi.openMain()
    } catch (error) {
      if (error?.status === 404) throw new Error(t('main.openDisabled'))
      throw error
    }
    if (!res?.sessionId || !(await actions.openSession(res.sessionId))) throw new Error(t('banner.openUnsupported'))
  })
  const feedback = openState.phase === 'error'
    ? { phase: 'error', text: err(openState.error) }
    : runState.phase === 'error'
      ? { phase: 'error', text: t('common.actionFailed', { message: err(runState.error) }) }
      : runState.phase === 'saved'
        ? { phase: 'saved', text: t('banner.runStarted') }
        : { phase: 'idle', text: '' }
  const runNow = () => runRound(async () => {
    const res = await adminApi.runNow()
    // The Host says whether a round actually started; when not, tell the user why.
    if (res && res.started === false) {
      const key = notStartedKey('banner.runReason', res.reason, status.data?.problems)
      const error = new Error(key ? knownText(t, key, String(res.reason)) : t('banner.runNotStarted'))
      error.notStarted = true
      throw error
    }
    setTimeout(status.reload, 1500)
  })

  return (
    <div className="tda-banner" data-kind={kind} role="region" aria-label={t('banner.label')}>
      {kind === 'disabled' ? <PowerGlyph /> : <Icon name={ICONS[kind]} size={18} className="tda-banner-icon" />}
      <div className="tda-banner-text">
        <strong className="tda-banner-title">{t(`banner.${kind}.title`)}</strong>
        <span className="tda-banner-body">{body}</span>
        {(kind === 'setup' || kind === 'frozen') && extraSetupProblems ? <span className="tda-banner-body">{extraSetupProblems}</span> : null}
        {/* Advisory problems while running (e.g. partial sandbox enforcement): weaker than an error. */}
        {kind !== 'setup' && kind !== 'frozen' && kind !== 'error' && problems ? (
          <span className="tda-banner-notice"><Icon name="circle-help" size={13} />{problems}</span>
        ) : null}
        {preview ? (
          <span className="tda-banner-notice tda-inline-gap">
            {t('preview.bannerNote')}
            <button type="button" className="tda-link" onClick={() => actions.setPreview(false)}>{t('preview.close')}</button>
          </span>
        ) : null}
        {today || failing > 0 ? (
          <span className="tda-banner-facts">
            {today ? <span data-full={today.full ? 'true' : undefined}>{t('banner.today', { calls: today.calls, limit: today.limit })}</span> : null}
            {failing > 0 ? (
              <button type="button" className="tda-link tda-banner-failing" onClick={onRevealChannels}>
                {tc(t, 'banner.failing', failing)}
              </button>
            ) : null}
          </span>
        ) : null}
      </div>
      <div className="tda-banner-actions">
        <Button size="sm" onClick={openMain} disabled={openState.phase === 'saving' || !mainOk} title={mainOk ? undefined : t('main.openDisabled')}>{t('banner.openMain')}</Button>
        <Button
          size="sm"
          variant="primary"
          onClick={runNow}
          disabled={runState.phase === 'saving' || data.roundRunning || kind === 'setup' || kind === 'frozen' || kind === 'disabled'}
          aria-describedby={runHintId}
        >
          {t('banner.runNow')}
        </Button>
        <span className="tda-save" role="status" aria-live="polite" data-phase={feedback.phase}>{feedback.text}</span>
        {/* Always visible (touch has no hover): what a manual run costs. */}
        <span id={runHintId} className="tda-banner-runhint">{t('banner.runHint')}</span>
      </div>
    </div>
  )
}
