import { useMemo, useState } from 'react'
import { MAX_SLOW_PERIODS, SLOW_DEFAULTS, SLOW_FACTORS } from '../../../../host/core/slow-defaults.js'
import { useAdmin } from '../context.js'
import { useSaveState } from '../hooks.js'
import { Button, SaveState, Switch } from '../controls/basic.jsx'
import { ZoneSelect } from '../controls/ZoneSelect.jsx'
import { clockText, readPeriod } from '../slow-period.js'
import { PaceSlider } from './PaceCard.jsx'

export function SlowControl({ cfg, write }) {
  const { t, err } = useAdmin()
  const [save, run] = useSaveState()
  const saving = save.phase === 'saving'
  const title = t('slow.title')
  return <section className="tda-slow" data-off={!cfg.slowEnabled}>
    <div className="tda-pace-line">
      <span className="tda-row-label">{title}</span>
      <SaveState state={save} t={t} errorText={err} />
      <Switch label={title} checked={cfg.slowEnabled} disabled={saving} onChange={slowEnabled => run(() => write({ slowEnabled }))} />
    </div>
    <PaceSlider index={SLOW_FACTORS.indexOf(cfg.slowFactor)} label={title} disabled={!cfg.slowEnabled || saving}
      labels={[t('slow.turtle'), t('slow.save'), t('slow.light')]} choose={i => run(() => write({ slowFactor: SLOW_FACTORS[i] }))} />
  </section>
}

function schedule(cfg) {
  return { zone: cfg.slowTimeZone, rows: cfg.slowPeriods.map(({ days, startMin, endMin }) => ({ days, start: clockText(startMin), end: clockText(endMin) })) }
}

export function SlowSchedule({ cfg, write }) {
  const { t, err, localeId } = useAdmin()
  const [save, run] = useSaveState()
  const [draft, setDraft] = useState(null)
  const { zone, rows } = draft ?? schedule(cfg)
  const periods = rows.map(readPeriod)
  const valid = periods.every(Boolean)
  const days = useMemo(() => {
    const format = new Intl.DateTimeFormat(localeId, { weekday: 'short' })
    return Array.from({ length: 7 }, (_, i) => format.format(new Date(2024, 0, i + 1))) // Jan 1 was Monday.
  }, [localeId])
  const change = (i, patch) => setDraft({ zone, rows: rows.map((row, j) => i === j ? { ...row, ...patch } : row) })
  const submit = async () => {
    if (!valid || !draft) return
    await run(() => write({ slowTimeZone: zone, slowPeriods: periods }))
    setDraft(null)
  }
  return <fieldset className="tda-schedule" disabled={save.phase === 'saving'}>
    <legend>{t('slow.title')}</legend>
    <div className="tda-slow-actions">
      <ZoneSelect zone={zone} label={t('slow.zone')} onChange={value => setDraft({ zone: value, rows })} />
      <button type="button" className="tda-link" onClick={() => setDraft(schedule(SLOW_DEFAULTS))}>{t('pace.reset')}</button>
    </div>
    {rows.map((row, i) => <div key={i} className="tda-period">
      <div className="tda-slow-days">
        {days.map((label, j) => {
          const day = j + 1
          const on = row.days.includes(day)
          return <button type="button" key={day} aria-pressed={on} disabled={on && row.days.length === 1}
            onClick={() => change(i, { days: on ? row.days.filter(d => d !== day) : [...row.days, day].sort() })}>{label}</button>
        })}
      </div>
      <div className="tda-slow-times">
        <input className="tda-input" aria-label={`${t('slow.start')} ${i + 1}`} maxLength={5} value={row.start} onChange={e => change(i, { start: e.target.value })} />
        –
        <input className="tda-input" aria-label={`${t('slow.end')} ${i + 1}`} maxLength={5} value={row.end} onChange={e => change(i, { end: e.target.value })} />
        <button type="button" className="tda-link" disabled={rows.length === 1} onClick={() => setDraft({ zone, rows: rows.filter((_, n) => n !== i) })}>{t('common.delete')}</button>
      </div>
    </div>)}
    {!valid && <div className="tda-field-error" role="alert">{t('slow.invalid')}</div>}
    <div className="tda-slow-actions">
      <button type="button" className="tda-link" disabled={rows.length >= MAX_SLOW_PERIODS}
        onClick={() => setDraft({ zone, rows: [...rows, { days: rows.at(-1).days, start: '', end: '' }] })}>+ {t('slow.add')}</button>
      {draft ? <><Button onClick={() => setDraft(null)}>{t('common.cancel')}</Button>
        <Button variant="primary" disabled={!valid} onClick={submit}>{t('common.save')}</Button></> : null}
      {!draft || save.phase === 'saving' ? <SaveState state={save} t={t} errorText={err} /> : null}
    </div>
  </fieldset>
}
