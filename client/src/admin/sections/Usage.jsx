// Both views use the same GET /usage snapshot and metric. Old days have no breakdown.
import { useState } from 'react'
import { useAdmin } from '../context.js'
import { compactUnits, shortDay, zoneLabel } from '../format.js'
import { usageRatio, usageSeries, usageMetric, usageLayers, LAYERS } from '../usage-chart.js'
import { AsyncBlock, Disclosure } from '../controls/layout.jsx'
import { Button, ValueChip } from '../controls/basic.jsx'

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
  const fmt = n => n.toLocaleString(localeId, { maximumFractionDigits: 2 })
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
      {compact ? <Button size="sm" onClick={onOpen}>{t('usage.details')}</Button>
        : <ValueChip>{metric}　{short(used)} / {short(limit)}</ValueChip>}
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
      <UsageChart rows={days} title={title} fmt={fmt} compact={compact} selected={selected} onSelect={compact ? undefined : setDate} />
      {!compact && <Breakdown day={selected} fmt={fmt} />}
      {!compact && <Disclosure label={t('usage.daily')} className="tda-daily-table">
        <div className="tda-table-wrap"><table className="tda-table">
          <thead><tr><th>{t('usage.date')}</th><th>{metric}</th>{LAYERS.map(key => <th key={key}>{t(`usage.${key}`)} (tokens)</th>)}</tr></thead>
          <tbody>{days.slice().reverse().map(day => {
            const values = usageLayers(day)
            return <tr key={day.date}><th scope="row">{day.date}</th><td>{fmt(day.value)}</td>{LAYERS.map((key, i) => <td key={key}>{values[i]?.tokens == null ? '—' : fmt(values[i].tokens)}</td>)}</tr>
          })}</tbody>
        </table></div>
      </Disclosure>}
    </> : <div className="tda-state">{t('usage.noData')}</div>}
  </>
}

function UsageChart({ rows, title, fmt, compact, selected, onSelect, hourly = false }) {
  const { t, localeId } = useAdmin()
  const [active, setActive] = useState(null)
  const [below, setBelow] = useState(false)
  function showTip(e, index) {
    setBelow(e.currentTarget.getBoundingClientRect().top < 170)
    setActive(index)
  }
  const [focus, setFocus] = useState(0)
  const peak = Math.max(...rows.map(usageMetric.read)) || 1
  const week = !hourly && rows.length === 7
  const bars = rows.map((row, i) => {
    const time = `${String(row.hour).padStart(2, '0')}:00`
    const label = hourly ? `${time} (UTC${row.offset >= 0 ? '+' : ''}${row.offset / 60})` : row.date
    const tick = hourly ? (row.hour % 6 === 0 ? time : '') : (week || i % 6 === 0 || i === rows.length - 1 ? shortDay(row.date) : '')
    return { row, label, tick, layers: usageLayers(row) }
  })
  const keys = new Set(bars.flatMap(b => b.layers.map(l => l.key)))
  const metric = t(usageMetric.label)
  const tip = bars[active]
  return <div className="tda-usage-chart">
    <div className="tda-legend">{[...keys].map(key => <span className="tda-legend-item" key={key}><i className={`tda-swatch tda-series-${key}`} />{t(`usage.${key}`)}</span>)}</div>
    <div className="tda-columns" data-hourly={hourly} data-compact={compact} data-week={week} role="group" aria-label={`${title} ${metric}`} onMouseLeave={() => setActive(null)}>
      {bars.map(({ row, label, tick, layers }, i) => {
        const chosen = onSelect && row === selected
        const info = layers.map(l => `${t(`usage.${l.key}`)} ${fmt(l.units)} ${metric}${l.tokens == null ? '' : `, ${fmt(l.tokens)} tokens`}`)
        return <button type="button" key={label} aria-label={[label, ...info].join('; ')} aria-pressed={chosen}
          tabIndex={(onSelect ? chosen : focus === i) ? 0 : -1} onMouseEnter={e => showTip(e, i)} onBlur={() => setActive(null)}
          onFocus={e => { setFocus(i); showTip(e, i); onSelect?.(row.date) }} onClick={e => { showTip(e, i); onSelect?.(row.date) }}
          onKeyDown={e => {
            if (e.key === 'Escape') return setActive(null)
            const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: rows.length - 1 }[e.key]
            if (next === undefined) return
            e.preventDefault()
            e.currentTarget.parentElement.children[next]?.focus()
          }}>
          <span className="tda-column-plot"><span className="tda-stack" style={{ height: `${row.used / peak * 100}%` }}>
            {layers.map(l => <i key={l.key} className={`tda-series-${l.key}`} style={{ flex: l.units * 20 }} />)}
          </span>{week && <b>{compactUnits(row.used, localeId, { axis: true })}</b>}</span>
          <span>{tick}</span>
        </button>
      })}
      {tip && <div className="tda-usage-tip" data-below={below} role="tooltip" style={{ '--pos': `${(active + 0.5) / rows.length * 100}%` }}>
        <strong>{tip.label}</strong><span>{metric}</span><span>Tokens</span>
        {tip.layers.map(l => <div key={l.key}><span className="tda-legend-item"><i className={`tda-swatch tda-series-${l.key}`} />{t(`usage.${l.key}`)}</span><span>{fmt(l.units)}</span><span>{l.tokens == null ? '—' : fmt(l.tokens)}</span></div>)}
        {tip.layers.length > 1 && <div><strong>{t('usage.total')}</strong><strong>{fmt(tip.row.used)}</strong><strong>{fmt(tip.layers.reduce((n, l) => n + l.tokens, 0))}</strong></div>}
      </div>}
    </div>
  </div>
}

function Breakdown({ day, fmt }) {
  const { t, localeId } = useAdmin()
  const short = n => {
    const scale = localeId === 'zh' || localeId === 'ja' ? 10_000 : n >= 1_000_000 ? 1_000_000 : 1000
    return compactUnits(n >= scale ? Math.round(n / scale) * scale : n, localeId)
  }
  const { hours, sources } = day
  return <div className="tda-breakdown" aria-live="polite">
    <header className="tda-chart-head"><strong>{day.date}</strong><span>{t(usageMetric.label)}　{short(day.value)}</span></header>
    {day.partial && <span className="tda-muted">{t('usage.partial')}</span>}
    {day.unknown > 0 && <span className="tda-muted">{t('usage.unknown', { count: day.unknown })}</span>}
    {hours?.length ? <>
      <strong>{t('usage.hourly')}</strong>
      <UsageChart key={day.date} rows={hours} title={t('usage.hourly')} fmt={fmt} hourly />
    </> : null}
    {sources?.length ? <>
      <strong>{t('usage.source')}</strong>
      {sources.map(row => <div className="tda-source" key={row.name}><span>{t(`usage.source.${row.name}`)}</span><div className="tda-progress"><span className="tda-progress-fill" style={{ width: `${day.value ? usageRatio(usageMetric.read(row), day.value) * 100 : 0}%` }} /></div><span>{short(usageMetric.read(row))}</span></div>)}
    </> : null}
    {!hours?.length && !sources?.length && <span className="tda-muted">{t('usage.noDetails')}</span>}
  </div>
}
