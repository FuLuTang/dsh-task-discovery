// Change log: paged, newest first.

import { useState } from 'react'
import { adminApi } from '../api.js'
import { useAdmin } from '../context.js'
import { formatDateTime, knownText } from '../format.js'
import { useResource } from '../hooks.js'
import { Button, Tag } from '../controls/basic.jsx'
import { AsyncBlock, Section } from '../controls/layout.jsx'
import { logSummaryText } from '../log-text.js'

const PAGE_SIZE = 20

export function ChangeLog({ defaultOpen }) {
  const { t } = useAdmin()
  return (
    <Section title={t('log.title')} description={t('log.desc')} defaultOpen={defaultOpen}>
      <LogBody />
    </Section>
  )
}

function LogBody() {
  const { t, err, rev, localeId } = useAdmin()
  const [page, setPage] = useState(0)
  const resource = useResource(() => adminApi.log({ offset: page * PAGE_SIZE, limit: PAGE_SIZE }), { rev, deps: [page] })
  const total = Number.isFinite(resource.data?.total) ? resource.data.total : 0
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  // Unknown enum values from newer Hosts show raw instead of a missing-key string.
  const label = (prefix, value) => knownText(t, `${prefix}.${value}`, String(value ?? ''))

  return (
    <AsyncBlock resource={resource} t={t} errorText={err} isEmpty={data => !data?.items?.length} empty={t('log.empty')}>
      {data => (
        <>
          <ul className="tda-list">
            {data.items.map((entry, index) => (
              <li key={`${entry.at}-${index}`} className="tda-item">
                <div className="tda-item-main">
                  <span className="tda-item-title-text">{logSummaryText(entry, t)}</span>
                  <span className="tda-item-meta">
                    <span>{formatDateTime(entry.at, localeId)}</span>
                    <Tag>{label('actor', entry.actor)}</Tag>
                    {entry.actor === 'main-agent' && entry.turnSource ? <span>{label('turn', entry.turnSource)}</span> : null}
                    <span>{label('target', entry.target)} · {label('log.action', entry.action)}</span>
                  </span>
                </div>
              </li>
            ))}
          </ul>
          <nav className="tda-pager" aria-label={t('log.pager')}>
            <Button size="sm" variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>{t('tomb.prev')}</Button>
            <span className="tda-small tda-muted">{t('tomb.page', { page: page + 1, pages, count: total })}</span>
            <Button size="sm" variant="ghost" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>{t('tomb.next')}</Button>
          </nav>
        </>
      )}
    </AsyncBlock>
  )
}
