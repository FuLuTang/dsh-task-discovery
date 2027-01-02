import { plainTitle } from '../../dock/inline-links.js'
import { Icon } from '../../ui/Icon.jsx'
import { useAdmin } from '../context.js'
import { AsyncBlock } from '../controls/layout.jsx'
import { ValueChip } from '../controls/basic.jsx'
import { checksSlowed, paceRows } from '../pace-display.js'
import { pendingWait } from '../format.js'
import { useNow } from '../hooks.js'
import { CurrentPace, LastCompaction } from './PaceCard.jsx'

export function Overview({ compatible, data, cfg, queue, showQueue }) {
  const { t, err, localeId } = useAdmin()
  const now = useNow()
  const wait = compatible && pendingWait(data.oldestPendingAt, now, localeId)
  const rows = !compatible || cfg?.enabled === false || data.frozen ? [] : paceRows(data, localeId, t)
  return <>
    <div className="tda-rhythm">
      {compatible && cfg?.enabled !== false && !data.frozen ? <CurrentPace pace={data.pace} /> : null}
      {rows.length ? <>
        <strong className="tda-pace-heading">{t('pace.actual')}</strong>
        <dl>{rows.map(([key, text]) => <div key={key}><dt>{t(key)}</dt><dd><ValueChip>{text}</ValueChip></dd></div>)}</dl>
        {checksSlowed(data) && <div>{t('pace.speed')}</div>}
      </> : null}
      {compatible && cfg?.slowEnabled && cfg.enabled !== false && !data.frozen && data.pace?.effective?.slowActive && <div>{t('slow.active')}</div>}
      {wait && <dl className="tda-wait"><div><dt>{t('overview.wait')}</dt><dd><ValueChip>{wait}</ValueChip></dd></div></dl>}
      <LastCompaction record={data.lastCompaction} />
    </div>
    <div className="tda-recent">
      <header><strong>{t('overview.recent')}</strong><button type="button" className="tda-link" onClick={showQueue}>{t('q.title')} <span aria-hidden="true">→</span></button></header>
      <AsyncBlock resource={queue} t={t} errorText={err}>
        {lists => {
          const items = [...lists.global, ...Object.values(lists.workspaces).flat()].sort((a, b) => b.createdAt - a.createdAt)
          return items.length ? items.slice(0, 3).map(item => (
            <div key={item.id}><Icon name={item.icon} size={16} /><span>{plainTitle(item.title)}</span></div>
          )) : <span className="tda-muted">{t('q.empty')}</span>
        }}
      </AsyncBlock>
    </div>
  </>
}
