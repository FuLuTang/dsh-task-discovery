import { useLayoutEffect, useRef, useState } from 'react'
import { useAdmin } from '../context.js'
import { useNow, useSaveState } from '../hooks.js'
import { formatRelative } from '../format.js'
import { compactionResult } from '../compaction.js'
import { INTENSITIES, presetChanges } from '../presets.js'
import { pacePreview } from '../pace-display.js'
import { NUMBER_UNITS } from '../validate.js'
import { Button, SaveState, ValueChip } from '../controls/basic.jsx'
import { registerPaceSlider } from '../../vendor/chatgpt-model-selector.js'

export function PaceSlider({ index, choose, disabled, labels, label, description, onTrial, bubbles, onPreview }) {
  const { t } = useAdmin()
  const ref = useRef(null)
  useLayoutEffect(() => {
    registerPaceSlider()
    const slider = ref.current
    slider.configure({
      index, disabled, bubbles, labels: labels ?? INTENSITIES.map(name => t(`intensity.${name}`)),
      label: label ?? t('settings.intensity.label'), description: description ?? '',
    })
    const onChange = event => {
      const next = event.detail?.index
      if (!disabled && Number.isInteger(next) && INTENSITIES[next] && next !== index) choose(next)
    }
    slider.addEventListener('change', onChange)
    const preview = event => {
      onPreview?.(event.detail)
      onTrial?.(INTENSITIES[event.detail] ?? null)
    }
    slider.addEventListener('pace-preview', preview)
    return () => {
      slider.removeEventListener('change', onChange)
      slider.removeEventListener('pace-preview', preview)
    }
  })
  return <tdx-pace-slider ref={ref} dir="ltr" />
}

export function CurrentPace({ pace }) {
  const { t } = useAdmin()
  if (!Number.isFinite(pace?.level)) return null
  const level = Math.min(5, Math.max(1, Math.round(pace.level)))
  return (
    <div className="tda-current-pace">
      <div className="tda-pace-line">
        {t('pace.current')}
        <span className="tda-signal" role="meter" aria-label={t('pace.current')} aria-valuemin={1} aria-valuemax={5} aria-valuenow={level}>
          {[1, 2, 3, 4, 5].map(i => <i key={i} data-lit={i <= level} />)}
        </span>
        <span className="tda-strong">{t(`pace.level.${level}`)}</span>
      </div>
    </div>
  )
}

export function LastCompaction({ record }) {
  const { t, localeId } = useAdmin()
  const now = useNow()
  const result = compactionResult(record, localeId, t)
  if (!result) return null
  return (
    <div className="tda-pace-line tda-compaction">
      {t('compact.title')}
      <span>{formatRelative(record.at, Math.max(now, record.at), localeId)} · {t(`compact.${record.source}`)}</span>
      <span className="tda-strong">{result}</span>
    </div>
  )
}

export function PaceCard({ cfg, write, pace }) {
  const { t, err, confirm, localeId } = useAdmin()
  const [save, run] = useSaveState()
  const [pending, setPending] = useState(null)
  const current = INTENSITIES.includes(cfg.intensity) ? cfg.intensity : 'balanced'
  const tuned = !!cfg.paceOverrides?.length
  const [trial, setTrial] = useState(null)
  const preview = trial && trial !== current ? pacePreview(pace, trial, localeId, t) : []
  const choose = async index => {
    const name = INTENSITIES[index]
    setPending(index)
    try {
      if (tuned) {
        const lines = presetChanges(cfg, name).map(c => c.from === c.to ? t('pace.resume', { label: t(`field.${c.key}.label`) }) : t('settings.intensity.change', {
          label: t(`field.${c.key}.label`), from: c.from, to: c.to, unit: t(NUMBER_UNITS[c.key]),
        }).trim())
        if (lines.length && !await confirm({
          title: name === current ? t('pace.resetTitle') : t('settings.intensity.confirm.title', { name: t(`intensity.${name}`) }),
          body: t('settings.intensity.confirm.body', { changes: lines.join('\n') }),
          confirm: name === current ? t('pace.reset') : t('settings.intensity.confirm.ok'), cancel: t('common.cancel'),
        })) return
      }
      await run(() => write({ intensity: name }))
    } finally { setPending(null) }
  }
  return (
    <div className="tda-pace-card">
      <div className="tda-pace-line">
        <span className="tda-row-label">{t('settings.intensity.label')}</span>
        <SaveState state={save} t={t} errorText={err} />
        {tuned ? <span className="tda-tuned tda-inline-gap">{t('pace.tuned')} <Button size="sm" disabled={pending !== null}
          onClick={() => choose(INTENSITIES.indexOf(current))}>{t('pace.reset')}</Button></span> : null}
      </div>
      <PaceSlider index={pending ?? INTENSITIES.indexOf(current)} choose={choose} disabled={pending !== null} onTrial={setTrial} />
      {preview.length ? <div className="tda-pace-preview" role="status">
        <strong>{t('pace.preview', { name: t(`intensity.${trial}`) })}</strong>
        <dl>{preview.map(([key, from, to]) => (
          <div key={key}><dt>{t(key)}</dt>
            <dd><ValueChip>{from}</ValueChip> → <ValueChip><b>{to}</b></ValueChip></dd></div>
        ))}</dl>
      </div> : null}
    </div>
  )
}
