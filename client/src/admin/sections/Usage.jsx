// Both views use the same GET /usage snapshot and metric. Old days have no breakdown.
import { useState } from 'react'
import { useAdmin } from '../context.js'
import { compactUnits, shortDay, zoneLabel } from '../format.js'
import { usageRatio, usageSeries, usageMetric, splitDay, SERIES } from '../usage-chart.js'
import { AsyncBlock } from '../controls/layout.jsx'

export function Usage({ usage, onOpen }) {
  const { t, err } = useAdmin()
  return <section className="tda-usage">
    <AsyncBlock resource={usage} t={t} errorText={err}>
      {data => <Trend data={data} onOpen={onOpen} />}
    </AsyncBlock>
  </section>
}

function Trend({ data, onOpen }) {
  const { t, localeId } = useAdmin()
  const [period, setPeriod] = useState(onOpen ? 7 : 30)
  const [date, setDate] = useState(null)
  const { days, peak, total, average } = usageSeries(data.days, period)
  const selected = days.find(day => day.date === date) ?? days.at(-1)
  const fmt = n => n.toLocaleString(localeId, { maximumFractionDigits: 1 })
  const short = n => compactUnits(n, localeId)
  const metric = t(usageMetric.label)
  const compact = !!onOpen
  const title = t(period === 7 ? 'usage.week' : 'usage.chartTitle')
  const limit = data.today.limit
  const used = usageMetric.read(data.today)
  const ratio = usageRatio(used, limit)
  return <>
    <header className="tda-chart-head">
      <strong>{compact ? `${title}　${metric}` : t('usage.todayLabel')}</strong>
      {compact ? <button type="button" className="tda-link" onClick={onOpen}>{t('usage.details')}</button>
        : <span>{metric}　{short(used)} / {short(limit)}</span>}
    </header>
    {!compact && <span className="tda-muted">{zoneLabel(data.timeZone, localeId)} · {t('usage.todayHint')}</span>}
    {data.today.unknown > 0 && <span className="tda-muted">{t('usage.unknown', { count: data.today.unknown })}</span>}
    {!compact && <div className="tda-progress" role="progressbar" aria-label={t('usage.todayLabel')} aria-valuenow={Math.round(100 * ratio)} data-level={ratio >= 1 ? 'full' : ratio >= 0.8 ? 'high' : 'normal'}>
      <span className="tda-progress-fill" style={{ width: `${ratio * 100}%` }} />
    </div>}
    {!compact && <div className="tda-chart-head">
      <strong>{metric}</strong>
      <div className="tda-tabs">{[7, 30].map(n => <button key={n} type="button" aria-pressed={period === n} onClick={() => { setPeriod(n); setDate(null) }}>{t(n === 7 ? 'usage.week' : 'usage.chartTitle')}</button>)}</div>
    </div>}
    {peak || days.some(d => d.unknown || d.partial) ? <>
      {!compact && <dl className="tda-totals">
        {Object.entries({ total, average, peak }).map(([key, value]) => <div key={key}><dt>{t(`usage.${key}`)}</dt><dd>{short(value)}</dd></div>)}
      </dl>}
      <div className="tda-columns" data-compact={compact} data-week={period === 7} role="group" aria-label={`${title} ${metric}`}>
        {days.map(({ date: key, value }, i) => {
          const label = `${key} ${metric} ${fmt(value)}`
          const bar = <><span className="tda-column-plot"><i style={{ height: `${value / (peak || 1) * 100}%` }} />{period === 7 && <b>{compactUnits(value, localeId, { axis: true })}</b>}</span>
            <span>{period === 7 || i % 6 === 0 || i === days.length - 1 ? shortDay(key) : ''}</span></>
          return compact ? <span key={key} aria-label={label} title={label}>{bar}</span> : (
            <button type="button" key={key} title={label} aria-label={label} aria-pressed={selected.date === key}
              tabIndex={selected.date === key ? 0 : -1} onClick={() => setDate(key)} onFocus={() => setDate(key)}
              onKeyDown={e => {
                const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: days.length - 1 }[e.key]
                if (next === undefined) return
                e.preventDefault()
                e.currentTarget.parentElement.children[next]?.focus()
              }}>{bar}</button>
          )
        })}
      </div>
      {!compact && <Breakdown day={selected} fmt={fmt} />}
      {!compact && <details className="tda-daily-table">
        <summary>{t('usage.daily')}</summary>
        <div className="tda-table-wrap"><table className="tda-table">
          <thead><tr><th>{t('usage.date')}</th><th>{metric}</th>{SERIES.map(key => <th key={key}>{t(`usage.${key}`)}</th>)}</tr></thead>
          <tbody>{days.slice().reverse().map(day => {
            const values = splitDay(day)
            return <tr key={day.date}><th scope="row">{day.date}</th><td>{fmt(day.value)}</td>{SERIES.map(key => <td key={key}>{fmt(values[key])}</td>)}</tr>
          })}</tbody>
        </table></div>
      </details>}
    </> : <div className="tda-state">{t('usage.noData')}</div>}
  </>
}

function Breakdown({ day, fmt }) {
  const { t } = useAdmin()
  const { hours, sources } = day
  const max = Math.max(1, ...(hours ?? []).map(usageMetric.read))
  return <div className="tda-breakdown" aria-live="polite">
    <header className="tda-chart-head"><strong>{day.date}</strong><span>{t(usageMetric.label)}　{fmt(day.value)}</span></header>
    {day.partial && <span className="tda-muted">{t('usage.partial')}</span>}
    {day.unknown > 0 && <span className="tda-muted">{t('usage.unknown', { count: day.unknown })}</span>}
    {hours?.length ? <>
      <strong>{t('usage.hourly')}</strong>
      <div className="tda-hours">{hours.map(row => {
        const label = `${String(row.hour).padStart(2, '0')}:00`
        const value = usageMetric.read(row)
        return <span key={`${row.hour}:${row.offset}`} title={`${label} (UTC${row.offset >= 0 ? '+' : ''}${row.offset / 60}) · ${fmt(value)}`}><i style={{ height: `${value / max * 100}%` }} />{row.hour % 6 === 0 && <span>{label}</span>}</span>
      })}</div>
    </> : null}
    {sources?.length ? <>
      <strong>{t('usage.source')}</strong>
      {sources.map(row => <div className="tda-source" key={row.name}><span>{t(`usage.source.${row.name}`)}</span><div className="tda-progress"><span className="tda-progress-fill" style={{ width: `${day.value ? usageRatio(usageMetric.read(row), day.value) * 100 : 0}%` }} /></div><span>{fmt(usageMetric.read(row))}</span></div>)}
    </> : null}
    {!hours?.length && !sources?.length && <span className="tda-muted">{t('usage.noDetails')}</span>}
  </div>
}
