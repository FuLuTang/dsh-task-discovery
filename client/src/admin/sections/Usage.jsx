// Usage: today's calls against the daily limit, and a 30-day stacked token chart drawn in SVG.

import { useState } from 'react'
import { adminApi } from '../api.js'
import { useAdmin } from '../context.js'
import { shortDay, tc } from '../format.js'
import { useResource } from '../hooks.js'
import { SERIES, formatTokens, usageBars, usageRatio } from '../usage-chart.js'
import { AsyncBlock, Section } from '../controls/layout.jsx'

const CHART_HEIGHT = 120
const BAR_STEP = 14
const BAR_WIDTH = 10
const AXIS_WIDTH = 40

export function Usage({ defaultOpen }) {
  const { t } = useAdmin()
  return (
    <Section title={t('usage.title')} description={t('usage.desc')} defaultOpen={defaultOpen}>
      <UsageBody />
    </Section>
  )
}

function UsageBody() {
  const { t, err, rev } = useAdmin()
  const usage = useResource(adminApi.usage, { rev })
  return (
    <AsyncBlock resource={usage} t={t} errorText={err}>
      {data => (
        <>
          <Today today={data.today} />
          <Chart days={Array.isArray(data.days) ? data.days : []} />
        </>
      )}
    </AsyncBlock>
  )
}

function Today({ today }) {
  const { t } = useAdmin()
  const calls = Number(today?.calls) || 0
  const limit = Number(today?.limit) || 0
  const ratio = usageRatio(calls, limit)
  const exhausted = limit > 0 && calls >= limit
  return (
    <div className="tda-today">
      <div className="tda-today-line">
        <span>{t('usage.today', { calls, limit })}</span>
        {exhausted ? <span className="tda-error-text">{t('usage.exhausted')}</span> : null}
      </div>
      <div
        className="tda-progress"
        role="progressbar"
        aria-label={t('usage.todayLabel')}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(calls, limit)}
        data-level={ratio >= 1 ? 'full' : ratio >= 0.8 ? 'high' : 'normal'}
      >
        <span className="tda-progress-fill" style={{ width: `${ratio * 100}%` }} />
      </div>
      <p className="tda-muted tda-small">{t('usage.todayHint')}</p>
    </div>
  )
}

function Chart({ days }) {
  const { t } = useAdmin()
  const [active, setActive] = useState(null)
  const chart = usageBars(days, CHART_HEIGHT)
  if (days.length === 0 || chart.empty) return <p className="tda-state">{t('usage.empty')}</p>

  const width = AXIS_WIDTH + days.length * BAR_STEP
  const bar = active === null ? null : chart.bars[active]
  const tip = bar
    ? tc(t, 'usage.tip', bar.calls, {
      date: bar.date,
      input: formatTokens(bar.values.input),
      output: formatTokens(bar.values.output),
      cache: formatTokens(bar.values.cache),
    })
    : t('usage.tipIdle')

  const onKeyDown = (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const last = chart.bars.length - 1
    setActive(prev => (prev === null ? last : Math.max(0, Math.min(last, prev + (event.key === 'ArrowRight' ? 1 : -1)))))
  }

  return (
    <div className="tda-chart">
      <div className="tda-chart-head">
        <span className="tda-subhead-title">{t('usage.chartTitle')}</span>
        <span className="tda-legend">
          {SERIES.map(key => (
            <span key={key} className="tda-legend-item"><span className={`tda-swatch tda-series-${key}`} />{t(`usage.${key}`)}</span>
          ))}
        </span>
      </div>
      <p className="tda-chart-tip tda-small" aria-live="polite">{tip}</p>
      <div className="tda-chart-scroll">
        <svg
          className="tda-chart-svg"
          width={width}
          height={CHART_HEIGHT + 18}
          viewBox={`0 0 ${width} ${CHART_HEIGHT + 18}`}
          role="group"
          aria-label={t('usage.chartLabel')}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onBlur={() => setActive(null)}
          onPointerLeave={() => setActive(null)}
        >
          <line className="tda-axis" x1={AXIS_WIDTH} x2={width} y1={CHART_HEIGHT + 0.5} y2={CHART_HEIGHT + 0.5} />
          <line className="tda-grid" x1={AXIS_WIDTH} x2={width} y1={0.5} y2={0.5} />
          <line className="tda-grid" x1={AXIS_WIDTH} x2={width} y1={CHART_HEIGHT / 2} y2={CHART_HEIGHT / 2} />
          <text className="tda-axis-label" x={AXIS_WIDTH - 6} y={9} textAnchor="end">{formatTokens(chart.max)}</text>
          <text className="tda-axis-label" x={AXIS_WIDTH - 6} y={CHART_HEIGHT / 2 + 4} textAnchor="end">{formatTokens(chart.max / 2)}</text>
          <text className="tda-axis-label" x={AXIS_WIDTH - 6} y={CHART_HEIGHT} textAnchor="end">0</text>
          {chart.bars.map((b, i) => {
            const x = AXIS_WIDTH + i * BAR_STEP + (BAR_STEP - BAR_WIDTH) / 2
            return (
              <g key={b.date} data-active={active === i ? 'true' : undefined}>
                {b.segments.map(seg => (
                  <rect key={seg.key} className={`tda-series-${seg.key}`} x={x} y={seg.y} width={BAR_WIDTH} height={Math.max(seg.h, 0.5)} rx={1} />
                ))}
                {/* Full-height hit area so short bars are easy to hover. */}
                <rect className="tda-hit" x={AXIS_WIDTH + i * BAR_STEP} y={0} width={BAR_STEP} height={CHART_HEIGHT} onPointerEnter={() => setActive(i)} />
                {i % 5 === 0 || i === chart.bars.length - 1
                  ? <text className="tda-axis-label" x={x + BAR_WIDTH / 2} y={CHART_HEIGHT + 14} textAnchor="middle">{shortDay(b.date)}</text>
                  : null}
              </g>
            )
          })}
        </svg>
      </div>
      <table className="tda-sr-only">
        <caption>{t('usage.chartTitle')}</caption>
        <thead>
          <tr><th scope="col">{t('usage.date')}</th><th scope="col">{t('usage.input')}</th><th scope="col">{t('usage.output')}</th><th scope="col">{t('usage.cache')}</th><th scope="col">{t('usage.callsCol')}</th></tr>
        </thead>
        <tbody>
          {chart.bars.map(b => (
            <tr key={b.date}><th scope="row">{b.date}</th><td>{b.values.input}</td><td>{b.values.output}</td><td>{b.values.cache}</td><td>{b.calls}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
