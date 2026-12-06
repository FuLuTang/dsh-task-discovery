// Settings: models (first, emphasized while unconfigured), master switch, run intensity with
// its six values, and the rest under "More settings". Every change saves immediately with an
// optimistic update that rolls back on failure.

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { adminApi } from '../api.js'
import { useAdmin } from '../context.js'
import { useExternalChange, useResource, useSaveState } from '../hooks.js'
import { INTENSITIES, INTENSITY_KEYS, applyLocalPatch, displayIntensity, presetChanges } from '../presets.js'
import { NUMBER_FIELDS, modelKey } from '../validate.js'
import { Button, SaveState, Select, Switch } from '../controls/basic.jsx'
import { knownText, tc } from '../format.js'
import { createFeedback } from '../kickoff.js'
import { takeoverCountOf } from '../channel-card.js'
import { AsyncBlock, FieldRow, Section } from '../controls/layout.jsx'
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

/** Save one patch: optimistic local apply, server answer wins, rollback on failure. */
function useConfigWriter(config, onConfigChanged) {
  const { actions } = useAdmin()
  return useCallback(async (patch) => {
    const before = config.data
    config.setData(current => applyLocalPatch(current, patch))
    try {
      const next = await adminApi.putConfig(patch)
      if (next && typeof next === 'object') config.setData(next)
      onConfigChanged?.()
      actions.refreshDock()
    } catch (error) {
      config.setData(before)
      throw error
    }
  }, [config, onConfigChanged, actions])
}

export function Settings({ setup, firstUse = false, status, defaultOpen, onConfigChanged }) {
  const { t, err, rev } = useAdmin()
  const [othersOpen, setOthersOpen] = useState(false)
  const config = useResource(adminApi.config, { rev })
  // Models changed inside a conversation are written back to the config by the Host, which may
  // not bump rev; re-read quietly every minute and when the page regains focus. Controls being
  // edited keep their drafts (TextField / ManualModel), selects simply follow the new value.
  const reloadConfig = config.reload
  useEffect(() => {
    const timer = setInterval(reloadConfig, 60_000)
    const onFocus = () => reloadConfig()
    window.addEventListener('focus', onFocus)
    return () => { clearInterval(timer); window.removeEventListener('focus', onFocus) }
  }, [reloadConfig])
  const models = useResource(adminApi.models)
  const write = useConfigWriter(config, onConfigChanged)

  return (
    <Section title={t('settings.title')} defaultOpen={defaultOpen}>
      <AsyncBlock resource={config} t={t} errorText={err}>
        {cfg => (
          <>
            {/* First use: one path only, step 1 (models) then step 2 (create); the rest folds. */}
            {firstUse ? <p className="tda-step">{t('settings.firstUse.step1')}</p> : null}
            <ModelsBlock
              cfg={cfg}
              models={models}
              write={write}
              emphasize={setup || !cfg.mainModel || !cfg.channelModel}
              firstUse={firstUse}
            />
            {firstUse ? <p className="tda-step">{t('settings.firstUse.step2')}</p> : null}
            <MainBinding status={status} onChanged={onConfigChanged} emphasize={setup || firstUse} />
            {firstUse ? (
              <button type="button" className="tda-disclosure" aria-expanded={othersOpen} onClick={() => setOthersOpen(v => !v)}>
                <ChevronGlyph className="tda-section-chevron" />
                {t('settings.firstUse.other')}
              </button>
            ) : null}
            {!firstUse || othersOpen ? (
              <>
                <div className="tda-rows">
                  <ToggleRow cfg={cfg} write={write} />
                  <IntensityRow cfg={cfg} write={write} foldValues={setup || firstUse} />
                  <BadgesRow />
                  <RemoteIconsRow />
                  <PreviewRow />
                </div>
                <MoreSettings cfg={cfg} write={write} />
              </>
            ) : null}
          </>
        )}
      </AsyncBlock>
    </Section>
  )
}

function ModelsBlock({ cfg, models, write, emphasize, firstUse }) {
  const { t } = useAdmin()
  const level = displayIntensity(cfg)
  return (
    <div className="tda-models" data-emphasize={emphasize ? 'true' : undefined}>
      <div className="tda-subhead">
        <span className="tda-subhead-title">{t('settings.models.title')}</span>
        <span className="tda-subhead-desc">{t(cfg.mainModel && cfg.channelModel ? 'settings.models.descReady' : 'settings.models.desc')}</span>
      </div>
      <div className="tda-rows">
        <ModelRow cfg={cfg} models={models} write={write} field="mainModel" />
        <ModelRow cfg={cfg} models={models} write={write} field="channelModel" />
      </div>
      {firstUse ? (
        <div className="tda-after">
          <span className="tda-strong">{t('settings.after.title')}</span>
          <ul>
            <li>{t('settings.after.create')}</li>
            <li>{t('settings.after.run', { level: t(`intensity.${level}`), budget: cfg.budgetDaily })}</li>
            <li>{t('settings.after.conversations')}</li>
          </ul>
        </div>
      ) : null}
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
      description={t(`settings.${field}.desc`)}
      details={t(`settings.${field}.syncNote`)}
      detailsLabel={t('common.more')}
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
  const { t, err, actions, rev } = useAdmin()
  const [save, run] = useSaveState()
  const [lastAction, setLastAction] = useState(null)
  const [created, setCreated] = useState(null)
  const channels = useResource(adminApi.channels, { rev })
  const main = status?.data?.main
  // Older Hosts send no `main`: say so instead of guessing.
  if (!main || typeof main !== 'object') {
    return (
      <div className="tda-rows">
        <FieldRow label={t('main.title')} description={t('main.unknown')} render={() => null} />
      </div>
    )
  }
  const state = typeof main.state === 'string' ? main.state : 'unknown'
  const ok = state === 'ok'
  const archived = state === 'archived'
  // Channel conversations a new main conversation can take over (one exists: ok or archived).
  const takeoverCount = takeoverCountOf(channels.data?.channels)

  const create = () => run(async () => {
    setLastAction('create')
    setCreated(null)
    const res = await adminApi.createMain()
    setCreated(createFeedback(res))
    status.reload()
    onChanged?.()
    actions.refreshDock()
  })
  const open = () => run(async () => {
    setLastAction('open')
    const res = await adminApi.openMain()
    if (!res?.sessionId || !(await actions.openSession(res.sessionId))) throw new Error(t('banner.openUnsupported'))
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
      {ok ? null : <p className="tda-effects">{effects.join(' ')}</p>}
    </div>
  )
}

/** "Preview layout": browser-local switch for three sample suggestions above the composer. */
function PreviewRow() {
  const { t, actions, preview: on } = useAdmin()
  return (
    <FieldRow
      label={t('preview.label')}
      description={t('preview.desc')}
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
      description={t('badges.desc')}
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
      description={t('remoteIcons.desc')}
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
      description={t('settings.enabled.desc')}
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

function IntensityRow({ cfg, write, foldValues = false }) {
  const { t, err, confirm } = useAdmin()
  const [save, run] = useSaveState()
  const current = displayIntensity(cfg)
  const groupLabel = useId()
  const refs = useRef([])
  // Roving focus: arrows move focus only; Enter, Space or a click selects (selecting writes six values).
  const [focusIndex, setFocusIndex] = useState(null)
  // While unconfigured the six numbers are noise: folded behind a disclosure.
  const [valuesOpen, setValuesOpen] = useState(!foldValues)
  const valuesId = useId()
  const tabStop = focusIndex ?? INTENSITIES.indexOf(current)

  const choose = async (name) => {
    if (name === current) return
    if (current === 'custom' && name !== 'custom') {
      const changes = presetChanges(cfg, name)
      if (changes.length > 0) {
        const lines = changes.map(c => t('settings.intensity.change', {
          label: t(`field.${c.key}.label`), from: c.from, to: c.to, unit: t(NUMBER_FIELDS[c.key].unit),
        }).trim())
        const ok = await confirm({
          title: t('settings.intensity.confirm.title', { name: t(`intensity.${name}`) }),
          body: t('settings.intensity.confirm.body', { changes: lines.join('\n') }),
          confirm: t('settings.intensity.confirm.ok'),
          cancel: t('common.cancel'),
        })
        if (!ok) return
      }
    }
    void run(() => write({ intensity: name }))
  }
  const onKeyDown = (event, index) => {
    const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (delta !== 0) {
      event.preventDefault()
      const next = (index + delta + INTENSITIES.length) % INTENSITIES.length
      setFocusIndex(next)
      refs.current[next]?.focus()
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      const next = event.key === 'Home' ? 0 : INTENSITIES.length - 1
      setFocusIndex(next)
      refs.current[next]?.focus()
    }
    // Enter and Space activate the native button (click) — that is the only way to select.
  }

  return (
    <div className="tda-row" data-stacked="true">
      <div className="tda-row-text">
        <span id={groupLabel} className="tda-row-label">{t('settings.intensity.label')}</span>
        <span className="tda-row-desc">{t('settings.intensity.desc')}</span>
      </div>
      <div className="tda-row-control tda-row-control-start">
        <div
          className="tda-segmented"
          role="radiogroup"
          aria-labelledby={groupLabel}
          onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocusIndex(null) }}
        >
          {INTENSITIES.map((name, index) => (
            <button
              key={name}
              ref={(el) => { refs.current[index] = el }}
              type="button"
              role="radio"
              aria-checked={current === name}
              tabIndex={tabStop === index ? 0 : -1}
              className="tda-segment"
              onFocus={() => setFocusIndex(index)}
              onClick={() => { void choose(name) }}
              onKeyDown={event => onKeyDown(event, index)}
              title={name === 'custom' ? t('settings.intensity.customTip') : undefined}
            >
              {t(`intensity.${name}`)}
            </button>
          ))}
        </div>
        <SaveState state={save} t={t} errorText={err} />
      </div>
      {foldValues ? (
        <button type="button" className="tda-disclosure" aria-expanded={valuesOpen} aria-controls={valuesId} onClick={() => setValuesOpen(!valuesOpen)}>
          <ChevronGlyph className="tda-section-chevron" size={12} />
          {t('settings.intensity.showValues')}
        </button>
      ) : null}
      {valuesOpen ? (
        <div id={valuesId} className="tda-preset-values">
          <p className="tda-muted tda-small">
            {current === 'custom' ? t('settings.intensity.customNote') : t('settings.intensity.presetNote', { name: t(`intensity.${current}`) })}
          </p>
          <div className="tda-rows tda-rows-nested">
            {INTENSITY_KEYS.map(key => <NumberRow key={key} field={key} cfg={cfg} write={write} />)}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function NumberRow({ field, cfg, write }) {
  const { t, err } = useAdmin()
  const [save, run] = useSaveState()
  return (
    <FieldRow
      label={t(`field.${field}.label`)}
      description={t(`field.${field}.desc`)}
      render={ids => (
        <NumberField
          field={field}
          value={cfg[field]}
          t={t}
          labelledBy={ids.labelId}
          describedBy={ids.descId}
          onCommit={value => run(() => write({ [field]: value })).then((ok) => { if (!ok) throw new Error('save failed') })}
        />
      )}
      aside={<SaveState state={save} t={t} errorText={err} />}
    />
  )
}

function MoreSettings({ cfg, write }) {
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
        <div id={bodyId} className="tda-rows">
          {MORE_NUMBER_KEYS.map(key => <NumberRow key={key} field={key} cfg={cfg} write={write} />)}
          <FieldRow
            label={t('field.outputLanguage.label')}
            description={t('field.outputLanguage.desc')}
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
