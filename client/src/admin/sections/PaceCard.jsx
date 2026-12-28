import { useEffect, useId, useRef, useState } from 'react'
import { useAdmin } from '../context.js'
import { useSaveState } from '../hooks.js'
import { INTENSITIES, presetChanges } from '../presets.js'
import { NUMBER_UNITS } from '../validate.js'
import { SaveState } from '../controls/basic.jsx'

const clamp = n => Math.max(0, Math.min(1, n))

// One continuous shape, including between the three stops.
function Radar({ progress: p }) {
  const beam = Math.PI * 2 / 3 * p
  const r = 30
  const x = r * Math.sin(beam), y = -r * Math.cos(beam)
  const light = clamp(2 * p), stars = clamp(2 * p - 1)
  return (
    <svg className="tda-radar" viewBox="-40 -40 80 80" aria-hidden="true" fill="currentColor"
      style={{ color: `color-mix(in srgb, var(--dsw-alias-brand-primary) ${30 + light * 70}%, var(--dsw-alias-label-secondary))` }}>
      <circle r={r + 6} opacity={0.05 + p * 0.04} />
      <g fill="none" stroke="currentColor" strokeWidth={1.4 + p * 0.1}>
        <circle r={r} opacity={0.95 - light * 0.35 - stars * 0.18} strokeDasharray={`${4 + light * 12} ${4 * (1 - light)}`} />
        <circle r={15 + stars * 5} opacity={light * 0.65} />
        <circle r={8 + stars * 2} opacity={stars * 0.65} />
      </g>
      <g transform={`rotate(${-27 * p})`} opacity={light}>
        <path d={`M0 0 V${-r} A${r} ${r} 0 0 1 ${x} ${y} Z`} opacity={0.16 + 0.2 * p} />
        <path d={`M0 0 L${x} ${y}`} stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </g>
      <circle r={8 + p} opacity="0.16" /><circle r={3.5 + p} />
      <g opacity={stars}>
        <circle r="2.5" cx="-18" cy="10" /><circle r="2" cx="12" cy="-13" />
        <path d="M24 -31 Q25 -25 30 -25 Q25 -24 24 -19 Q23 -24 18 -25 Q23 -25 24 -31" />
      </g>
    </svg>
  )
}

function PaceSlider({ index, choose, disabled, labelId, hintId }) {
  const { t } = useAdmin()
  const [position, setPosition] = useState(index / 2)
  const drag = useRef(null)
  const track = useRef(null)
  const frame = useRef(null)
  const snap = target => {
    cancelAnimationFrame(frame.current)
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || target === position) {
      setPosition(target)
      return
    }
    const start = performance.now()
    const tick = now => {
      const u = clamp((now - start) / 320)
      const eased = 1 - (1 - u) ** 2 * (1 - 2.4 * u)
      setPosition(position + (target - position) * eased)
      if (u < 1) frame.current = requestAnimationFrame(tick)
    }
    frame.current = requestAnimationFrame(tick)
  }
  useEffect(() => {
    if (drag.current === null) snap(index / 2)
    return () => cancelAnimationFrame(frame.current)
  }, [index])
  const read = e => {
    const { left, width } = track.current.getBoundingClientRect()
    return clamp((e.clientX - left) / width)
  }
  const down = e => {
    if (disabled || e.button !== 0 || !e.isPrimary) return
    e.currentTarget.focus({ preventScroll: true })
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = e.pointerId
    cancelAnimationFrame(frame.current)
    setPosition(read(e))
  }
  const finish = e => {
    if (drag.current !== e.pointerId) return
    drag.current = null
    const next = e.type === 'pointerup' && !disabled ? Math.round(read(e) * 2) : index
    if (next === index) snap(index / 2)
    else choose(next)
  }
  const keyDown = e => {
    const next = { ArrowRight: index + 1, ArrowUp: index + 1, ArrowLeft: index - 1, ArrowDown: index - 1, Home: 0, End: 2 }[e.key]
    if (next === undefined) return
    e.preventDefault()
    if (!disabled && drag.current === null && next >= 0 && next <= 2 && next !== index) choose(next)
  }
  const selected = Math.round(clamp(position) * 2)
  const labels = INTENSITIES.map(name => t(`intensity.${name}`))
  return (
    <div className="tda-tuner">
      <Radar progress={clamp(position)} />
      <div className="tda-scale" dir="ltr" data-long={labels.some(label => label.length > 8)}>
        <div className="tda-slider" role="slider" tabIndex={0} aria-labelledby={labelId} aria-describedby={hintId}
          aria-valuemin={1} aria-valuemax={3} aria-valuenow={selected + 1} aria-valuetext={t(`intensity.${INTENSITIES[selected]}`)}
          aria-disabled={disabled} onKeyDown={keyDown} onPointerDown={down}
          onPointerMove={e => { if (drag.current === e.pointerId) setPosition(read(e)) }}
          onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
          <div className="tda-rail" ref={track}>
            <div className="tda-fill" style={{ width: `${clamp(position) * 100}%` }} />
            {[0, 50, 100].map(stop => <i key={stop} style={{ left: `${stop}%` }} />)}
            <span className="tda-thumb" style={{ left: `${position * 100}%` }} />
          </div>
        </div>
        <div className="tda-stops">
          {INTENSITIES.map((name, i) => <button key={name} type="button" tabIndex={-1} data-selected={selected === i}
            aria-disabled={disabled} onClick={() => { if (!disabled && i !== index) choose(i) }}>{labels[i]}</button>)}
        </div>
      </div>
    </div>
  )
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
  const labelId = useId(), hintId = useId()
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
        <span id={labelId} className="tda-row-label">{t('settings.intensity.label')}</span>
        <SaveState state={save} t={t} errorText={err} />
        {tuned ? <span className="tda-tuned tda-row-desc">{t('pace.tuned')} · <button type="button" disabled={pending !== null}
          onClick={() => choose(INTENSITIES.indexOf(current))}>{t('pace.reset')}</button></span> : null}
      </div>
      <div id={hintId} className="tda-row-desc">{t('settings.intensity.desc')}</div>
      <PaceSlider index={pending ?? INTENSITIES.indexOf(current)} choose={choose} disabled={pending !== null} labelId={labelId} hintId={hintId} />
      {cfg.enabled !== false ? <CurrentPace pace={pace} /> : null}
    </div>
  )
}
