import { useState } from 'react'
import { apiRequest } from '../../api/http.js'
import { useAdmin } from '../context.js'
import { useResource, useSaveState } from '../hooks.js'
import { SaveState } from '../controls/basic.jsx'
import { AsyncBlock, Disclosure } from '../controls/layout.jsx'
import { Icon } from '../../ui/Icon.jsx'
import { PaceSlider } from './PaceCard.jsx'

function LocalSamples() {
  const { t, err } = useAdmin()
  const samples = useResource(() => apiRequest('GET', 'telemetry/preview'))
  return <AsyncBlock resource={samples} t={t} errorText={err}>
    {data => data.samples.length ? data.samples.slice(0, 3).map((sample, i) => (
      <div className="tda-comparison" key={i}>
        {['before', 'after'].map(key => {
          const { channel, title, detail } = sample[key]
          return <div key={key}>
            <div className="tda-row-desc">{t(`telemetry.${key}`)}{channel && ` · ${channel}`}</div>
            <strong>{title}</strong>
            <div>{detail}</div>
          </div>
        })}
      </div>
    )) : <div className="tda-row-desc">{t('telemetry.empty')}</div>}
  </AsyncBlock>
}

export function TelemetryCard({ cfg, write }) {
  const { t, err } = useAdmin()
  const [open, setOpen] = useState(false)
  const [save, run] = useSaveState()
  const [pending, setPending] = useState(null)
  const [preview, setPreview] = useState(null)
  const index = pending ?? ([2, 3].includes(cfg.telemetryLevel) ? cfg.telemetryLevel - 1 : 0)
  const choose = async next => {
    setPending(next)
    await run(() => write({ telemetryLevel: next + 1 }))
    setPending(null)
  }
  const level = (preview ?? index) + 1
  const description = t(`telemetry.summary${level}`)
  return <div className="tda-telemetry">
    <div className="tda-pace-line">
      <span className="tda-subhead-title">{t('telemetry.title')}</span>
      <SaveState state={save} t={t} errorText={err} />
    </div>
    <PaceSlider index={index} choose={choose} disabled={pending !== null} label={t('telemetry.title')}
      bubbles={[1, 2, 3].map(n => t(`telemetry.bubble${n}`))} onPreview={setPreview}
      labels={['off', 'basic', 'more'].map(k => t(`telemetry.${k}`))} description={description} />
    <div aria-live="polite">{description}</div>
    <Disclosure label={t('telemetry.preview')} onToggle={e => setOpen(e.currentTarget.open)}>
      <div className="tda-sharing">
        <div className="tda-inset">
          <strong><Icon name={level === 1 ? 'square-check' : 'send'} />{t(level === 1 ? 'telemetry.off' : 'telemetry.sent')}</strong>
          {t(`telemetry.level${level}`)}
        </div>
        {level > 1 && <div className="tda-inset">
          <strong><Icon name="square-check" />{t('telemetry.excluded')}</strong>
          {t('telemetry.excludedItems')}
        </div>}
      </div>
      {level > 1 && <div className="tda-destination">{t('telemetry.destination')}</div>}
      {level === 3 && open && <>
        <strong className="tda-sample-title"><Icon name="file-text" />{t('telemetry.samples')}</strong>
        <div>{t('telemetry.local')}</div>
        <LocalSamples />
      </>}
    </Disclosure>
  </div>
}
