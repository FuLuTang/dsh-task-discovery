// Settings: models (first, emphasized while unconfigured), master switch, check frequency,
// daily limit, and the rest under "More settings". Every change saves immediately with an
// optimistic update that rolls back on failure.

import { useCallback, useId, useState, useSyncExternalStore } from 'react'
import { adminApi } from '../api.js'
import { useAdmin } from '../context.js'
import { useExternalChange, useResource, useSaveState } from '../hooks.js'
import { PaceCard } from './PaceCard.jsx'
import { SlowControl, SlowSchedule } from './SlowPeriod.jsx'
import { TelemetryCard } from './TelemetryCard.jsx'
import { BASE_FIELDS } from '../presets.js'
import { modelKey } from '../validate.js'
import { Button, SaveState, Select, Switch } from '../controls/basic.jsx'
import { knownText, tc } from '../format.js'
import { ZoneSelect } from '../controls/ZoneSelect.jsx'
import { createFeedback } from '../kickoff.js'
import { takeoverCountOf } from '../channel-card.js'
import { AsyncBlock, FieldRow } from '../controls/layout.jsx'
import { NumberField } from '../controls/NumberField.jsx'
import { ChevronGlyph } from '../../ui/Icon.jsx'
import { ModelPicker } from './ModelPicker.jsx'
import { remoteIconsFlag } from '../../ui/remote-brands.js'

/** outputLanguage values (CONTRACT §14). Each language is named in itself, whatever the UI language. */
export const OUTPUT_LANGUAGES = Object.freeze(['auto', 'zh', 'en', 'de', 'es', 'fr', 'ja', 'pt', 'ru'])
const LANGUAGE_NAMES = { zh: '中文', en: 'English', de: 'Deutsch', es: 'Español', fr: 'Français', ja: '日本語', pt: 'Português', ru: 'Русский' }

const MORE_NUMBER_KEYS = [
  'maxItems', 'listCap', 'scriptConcurrency', 'agentConcurrency', 'guardCalls', 'guardMin',
  'idleCompactMin', 'compactMinTokens', 'compactMinPercent', 'userActiveWindowMin',
]

/** Save one patch; the Host's answer is the new config. */
function useConfigWriter(config, onConfigChanged) {
  const { actions } = useAdmin()
  return useCallback(async (patch) => {
    config.setData(await adminApi.putConfig(patch))
    if (patch.telemetryLevel === 1) actions.stopObservations()
    onConfigChanged?.()
    actions.refreshDock()
  }, [config, onConfigChanged, actions])
}

export function Settings({ compatible, setup, firstUse, status, config, advanced, onConfigChanged, children }) {
  const { t, err } = useAdmin()
  const models = useResource(adminApi.models)
  const write = useConfigWriter(config, onConfigChanged)
  const needsMain = status.data?.main?.state !== 'ok'
  return (
    <AsyncBlock resource={config} t={t} errorText={err}>
      {cfg => advanced ? (
        <>
          {compatible && Array.isArray(cfg.slowPeriods) && <SlowSchedule cfg={cfg} write={write} />}
          <MoreSettings compatible={compatible} cfg={cfg} write={write} />
        </>
      ) : (
        <div className="tda-general">
          {compatible && !firstUse && <PaceCard cfg={cfg} write={write} pace={status.data?.pace} />}
          {compatible && !firstUse && Array.isArray(cfg.slowPeriods) && <SlowControl cfg={cfg} write={write} />}
          {firstUse && <p className="tda-step">{t('settings.firstUse.step1')}</p>}
          <ModelsBlock cfg={cfg} models={models} write={write} emphasize={setup || !cfg.mainModel || !cfg.channelModel} />
          {firstUse && <p className="tda-step">{t('settings.firstUse.step2')}</p>}
          {needsMain && <MainBinding status={status} onChanged={onConfigChanged} emphasize />}
          {compatible && firstUse && <PaceCard cfg={cfg} write={write} pace={status.data?.pace} />}
          {compatible && firstUse && Array.isArray(cfg.slowPeriods) && <SlowControl cfg={cfg} write={write} />}
          <div className="tda-rows">
            <ToggleRow cfg={cfg} write={write} />
            {compatible && <NumberRow field="budgetUnits" cfg={cfg} write={write} />}
          </div>
          {children}
          <div className="tda-rows">
            <BadgesRow />
            <RemoteIconsRow />
            <PreviewRow />
          </div>
          <TelemetryCard cfg={cfg} write={write} />
        </div>
      )}
    </AsyncBlock>
  )
}

function ModelsBlock({ cfg, models, write, emphasize }) {
  const { t } = useAdmin()
  return (
    <div className="tda-models" data-emphasize={emphasize ? 'true' : undefined}>
      <div className="tda-subhead">
        <span className="tda-subhead-title">{t('settings.models.title')}</span>
      </div>
      <div className="tda-settings-grid">
        <ModelRow cfg={cfg} models={models} write={write} field="mainModel" />
        <ModelRow cfg={cfg} models={models} write={write} field="channelModel" />
      </div>
    </div>
  )
}

function ModelRow({ cfg, models, write, field }) {
  const { t, err } = useAdmin()
  const [save, run] = useSaveState()
  const value = cfg[field] ?? null
  const [synced, expect] = useExternalChange(modelKey(value))
  return (
    <FieldRow
      label={t(`settings.${field}.label`)}
      render={ids => (
        <ModelPicker
          models={models}
          value={value}
          onChange={(next) => {
            expect([modelKey(next), modelKey(value)])
            void run(() => write({ [field]: next }))
          }}
          labelledBy={ids.labelId}
          describedBy={ids.descId}
        />
      )}
      aside={synced && save.phase === 'idle'
        ? <span className="tda-save tda-synced" role="status">{t('settings.model.synced')}</span>
        : <SaveState state={save} t={t} errorText={err} />}
    />
  )
}

/** Main conversation binding (GET /status `main`), with create / re-create. */
function MainBinding({ status, onChanged, emphasize }) {
  const { t, err, actions, rev, localeId } = useAdmin()
  const [save, run] = useSaveState()
  const [lastAction, setLastAction] = useState(null)
  const [created, setCreated] = useState(null)
  const channels = useResource(adminApi.channels, { rev })
  const state = status?.data?.main?.state
  if (!state) return null
  const ok = state === 'ok'
  const archived = state === 'archived'
  // Channel conversations a new main conversation can take over (one exists: ok or archived).
  const takeoverCount = takeoverCountOf(channels.data?.channels)

  const create = () => run(async () => {
    setLastAction('create')
    setCreated(null)
    const res = await adminApi.createMain(localeId)
    setCreated(createFeedback(res))
    status.reload()
    onChanged?.()
    actions.refreshDock()
  })
  const open = () => run(async () => {
    setLastAction('open')
    const res = await adminApi.openMain()
    if (!(await actions.openSession(res.sessionId))) throw new Error(t('banner.openUnsupported'))
  })

  // What creating does, in one or two short sentences.
  const effects = [
    t(state === 'never-created' ? 'main.effect.first' : 'main.effect.again'),
    takeoverCount > 0 ? tc(t, 'main.effect.takeover', takeoverCount) : null,
  ].filter(Boolean)
  const lines = [
    knownText(t, `main.state.${state}`, state),
    // Only when lost (not before the first creation): what freezing means, in one sentence.
    ...(ok || state === 'never-created' ? [] : archived ? [t('main.archivedNote'), t('main.missingNote')] : [t('main.missingNote')]),
  ]

  let feedback = null
  if (save.phase === 'saving') feedback = { phase: 'saving', text: lastAction === 'create' ? t('main.creating') : t('common.saving') }
  else if (lastAction === 'create' && created && save.phase !== 'error') feedback = { phase: 'saved', text: t(created.key), canOpen: created.canOpen }
  else if (save.phase === 'error') {
    const e = save.error
    feedback = {
      phase: 'error',
      text: lastAction === 'create'
        ? (e?.status === 409 && e?.code === 'main-exists' ? t('main.exists') : t('main.createFailed', { message: err(e) }))
        : t('common.actionFailed', { message: err(e) }),
    }
  }

  return (
    <div className="tda-rows tda-main-binding" data-state={state} data-emphasize={emphasize && !ok ? 'true' : undefined}>
      <FieldRow
        label={t('main.title')}
        description={lines.map((text, k) => <span key={k} className={k === 1 && archived ? 'tda-desc-line tda-strong' : 'tda-desc-line'}>{text}</span>)}
        render={() => (ok
          ? <Button size="sm" onClick={open} disabled={save.phase === 'saving'}>{t('banner.openMain')}</Button>
          : (
            <Button size="sm" variant={archived ? 'default' : 'primary'} onClick={create} disabled={save.phase === 'saving'}>
              {save.phase === 'saving' && lastAction === 'create' ? t('main.creating') : t(state === 'never-created' ? 'main.create' : 'main.recreate')}
            </Button>
          ))}
        aside={feedback ? (
          <span className="tda-inline-gap">
            <span className="tda-save" role="status" aria-live="polite" data-phase={feedback.phase}>{feedback.text}</span>
            {/* After creation: offer the main conversation, never jump there by itself. */}
            {feedback.canOpen && !ok ? <button type="button" className="tda-link" onClick={open}>{t('banner.openMain')}</button> : null}
          </span>
        ) : null}
      />
      {ok || state === 'never-created' ? null : <p className="tda-effects">{effects.join(' ')}</p>}
    </div>
  )
}

/** "Preview layout": browser-local switch for three sample suggestions above the composer. */
function PreviewRow() {
  const { t, actions, preview: on } = useAdmin()
  return (
    <FieldRow
      label={t('preview.label')}
      render={ids => <Switch checked={!!on} onChange={value => actions.setPreview(value)} labelledBy={ids.labelId} describedBy={ids.descId} />}
    />
  )
}

/** "Sidebar badges": browser-local switch (on by default) for the workspace counts in the sidebar. */
function BadgesRow() {
  const { t, actions, badges: on } = useAdmin()
  return (
    <FieldRow
      label={t('badges.label')}
      render={ids => <Switch checked={!!on} onChange={value => actions.setBadges(value)} labelledBy={ids.labelId} describedBy={ids.descId} />}
    />
  )
}

/** "Load missing brand icons online": browser-local switch (on by default); off = letter tiles only. */
function RemoteIconsRow() {
  const { t } = useAdmin()
  const flag = remoteIconsFlag()
  const on = useSyncExternalStore(flag.subscribe, flag.getSnapshot, () => true)
  return (
    <FieldRow
      label={t('remoteIcons.label')}
      render={ids => <Switch checked={on} onChange={value => flag.set(value)} labelledBy={ids.labelId} describedBy={ids.descId} />}
    />
  )
}

function ToggleRow({ cfg, write }) {
  const { t, err } = useAdmin()
  const [save, run] = useSaveState()
  return (
    <FieldRow
      label={t('settings.enabled.label')}
      render={ids => (
        <Switch
          checked={cfg.enabled !== false}
          onChange={value => run(() => write({ enabled: value }))}
          labelledBy={ids.labelId}
          describedBy={ids.descId}
        />
      )}
      aside={<SaveState state={save} t={t} errorText={err} />}
    />
  )
}

function ZoneRow({ cfg, write }) {
  const { t, err } = useAdmin()
  const [save, run] = useSaveState()
  const zone = cfg.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone
  return <FieldRow label={t('usage.zone')} render={ids => (
    <ZoneSelect zone={zone} labelledBy={ids.labelId} onChange={timeZone => run(() => write({ timeZone }))} />
  )} aside={<SaveState state={save} t={t} errorText={err} />} />
}

function NumberRow({ field, cfg, write }) {
  const { t, err } = useAdmin()
  const [save, run] = useSaveState()
  return (
    <FieldRow
      label={cfg.paceOverrides?.includes(field) ? t('pace.manual', { label: t(`field.${field}.label`) }) : t(`field.${field}.label`)}
      render={ids => (
        <NumberField
          field={field}
          commitEqual={BASE_FIELDS.includes(field)}
          disabled={save.phase === 'saving' && BASE_FIELDS.includes(field)}
          value={cfg[field]}
          t={t}
          labelledBy={ids.labelId}
          describedBy={ids.descId}
          onCommit={value => run(() => write({ [field]: value })).then((ok) => { if (!ok) throw new Error('save failed') })}
        />
      )}
      aside={<>
        {cfg.paceOverrides?.includes(field) && <button type="button" className="tda-link" disabled={save.phase === 'saving'}
          aria-label={t('pace.resume', { label: t(`field.${field}.label`) })}
          onClick={() => run(() => write({ restorePace: field }))}>{t('pace.reset')}</button>}
        <SaveState state={save} t={t} errorText={err} />
      </>}
    />
  )
}

function MoreSettings({ compatible, cfg, write }) {
  const { t, err } = useAdmin()
  const [open, setOpen] = useState(false)
  const [langSave, runLang] = useSaveState()
  const bodyId = useId()
  return (
    <div className="tda-more-settings">
      <button type="button" className="tda-disclosure" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
        <ChevronGlyph className="tda-section-chevron" size={12} />
        {t('settings.more')}
      </button>
      {open ? (
        <div id={bodyId} className="tda-settings-grid">
          {compatible && <details className="tda-base-pace">
            <summary>{t('pace.base')}</summary>
            <div className="tda-settings-grid tda-rows-nested">
              {BASE_FIELDS.map(key => <NumberRow key={key} field={key} cfg={cfg} write={write} />)}
            </div>
          </details>}
          {MORE_NUMBER_KEYS.map(key => <NumberRow key={key} field={key} cfg={cfg} write={write} />)}
          {compatible && <ZoneRow cfg={cfg} write={write} />}
          <FieldRow
            label={t('field.outputLanguage.label')}
            render={ids => (
              <Select
                value={cfg.outputLanguage ?? 'auto'}
                labelledBy={ids.labelId}
                describedBy={ids.descId}
                options={OUTPUT_LANGUAGES.map(v => ({ value: v, label: LANGUAGE_NAMES[v] ?? t(`lang.${v}`) }))}
                onChange={value => runLang(() => write({ outputLanguage: value }))}
              />
            )}
            aside={<SaveState state={langSave} t={t} errorText={err} />}
          />
        </div>
      ) : null}
    </div>
  )
}
