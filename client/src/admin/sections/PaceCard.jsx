import { useLayoutEffect, useRef, useState } from 'react'
import { useAdmin } from '../context.js'
import { useSaveState } from '../hooks.js'
import { INTENSITIES, presetChanges } from '../presets.js'
import { NUMBER_UNITS } from '../validate.js'
import { SaveState } from '../controls/basic.jsx'
import { registerPaceSlider } from '../../vendor/chatgpt-model-selector.js'

export function PaceSlider({ index, choose, disabled, labels, label, description }) {
  const { t } = useAdmin()
  const ref = useRef(null)
  useLayoutEffect(() => {
    registerPaceSlider()
    const slider = ref.current
    slider.configure({
      index, disabled, labels: labels ?? INTENSITIES.map(name => t(`intensity.${name}`)),
      label: label ?? t('settings.intensity.label'), description: description ?? t('settings.intensity.desc'),
    })
    const onChange = event => {
      const next = event.detail?.index
      if (!disabled && Number.isInteger(next) && INTENSITIES[next] && next !== index) choose(next)
    }
    slider.addEventListener('change', onChange)
    return () => slider.removeEventListener('change', onChange)
  })
  return <tdx-pace-slider ref={ref} dir="ltr" />
}

function CurrentPace({ pace }) {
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
      <div className="tda-row-desc">{t(`pace.reason.${pace.reason}`, { days: Math.floor(pace.awayDays) })}</div>
    </div>
  )
}

export function PaceCard({ cfg, pace, write }) {
  const { t, err, confirm } = useAdmin()
  const [save, run] = useSaveState()
  const [pending, setPending] = useState(null)
  const current = INTENSITIES.includes(cfg.intensity) ? cfg.intensity : 'balanced'
  const tuned = presetChanges(cfg, current).length > 0
  const choose = async index => {
    const name = INTENSITIES[index]
    setPending(index)
    try {
      if (tuned) {
        const lines = presetChanges(cfg, name).map(c => t('settings.intensity.change', {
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
        {tuned ? <span className="tda-tuned tda-row-desc">{t('pace.tuned')} · <button type="button" disabled={pending !== null}
          onClick={() => choose(INTENSITIES.indexOf(current))}>{t('pace.reset')}</button></span> : null}
      </div>
      <div className="tda-row-desc">{t('settings.intensity.desc')}</div>
      <PaceSlider index={pending ?? INTENSITIES.indexOf(current)} choose={choose} disabled={pending !== null} />
      {cfg.enabled !== false ? <CurrentPace pace={pace} /> : null}
    </div>
  )
}
