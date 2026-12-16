// Tombstone search (paged) and purge-before-date.

import { linksAsText } from '../log-text.js'
import { useId, useState } from 'react'
import { adminApi } from '../api.js'
import { useAdmin } from '../context.js'
import { formatDateTime, tc, todayInputValue, tombLabel } from '../format.js'
import { useDebounced, useResource, useSaveState } from '../hooks.js'
import { dateInputToEpoch } from '../validate.js'
import { Button, Tag } from '../controls/basic.jsx'
import { AsyncBlock } from '../controls/layout.jsx'

const PAGE_SIZE = 20
const STATUS_TONE = { clicked: 'success', skipped: 'neutral', invalid: 'warn' }

export function Tombstones() {
  const { t, err, rev, localeId, confirm } = useAdmin()
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const q = useDebounced(query.trim(), 300)
  const resource = useResource(
    () => adminApi.tombstones({ q, offset: page * PAGE_SIZE, limit: PAGE_SIZE }),
    { rev, deps: [q, page] },
  )
  const [purgeDate, setPurgeDate] = useState('')
  const [purgeState, runPurge] = useSaveState()
  const [purged, setPurged] = useState(null)
  const searchId = useId()
  const dateId = useId()

  const total = Number.isFinite(resource.data?.total) ? resource.data.total : 0
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const purge = async () => {
    const before = dateInputToEpoch(purgeDate)
    if (before === null) return
    const ok = await confirm({
      title: t('tomb.purgeConfirm.title', { date: purgeDate }),
      body: t('tomb.purgeConfirm.body'),
      confirm: t('tomb.purge'),
      cancel: t('common.cancel'),
      danger: true,
    })
    if (!ok) return
    setPurged(null)
    await runPurge(async () => {
      const res = await adminApi.purgeTombstones(before)
      setPurged(Number.isFinite(res?.removed) ? res.removed : 0)
      setPage(0)
      resource.reload()
    })
  }

  return (
    <div className="tda-tombstones">
      <div className="tda-subhead">
        <span className="tda-subhead-title">{t('tomb.title')}</span>
        <span className="tda-subhead-desc">{t('tomb.desc')}</span>
      </div>
      <div className="tda-inline-form">
        <label htmlFor={searchId} className="tda-sr-only">{t('tomb.search')}</label>
        <input
          id={searchId}
          type="search"
          className="tda-input tda-grow"
          value={query}
          placeholder={t('tomb.search')}
          onChange={(e) => { setQuery(e.target.value); setPage(0) }}
        />
      </div>
      <AsyncBlock
        resource={resource}
        t={t}
        errorText={err}
        isEmpty={data => !data?.items?.length}
        empty={q ? t('tomb.noMatch') : t('tomb.empty')}
      >
        {data => (
          <>
            <ul className="tda-list">
              {data.items.map(ev => (
                <li key={ev.id} className="tda-item">
                  <div className="tda-item-main">
                    <span className="tda-item-title-text">{linksAsText(ev.title)}</span>
                    <span className="tda-item-meta">
                      {/* Skipped (×, "skip for now") and Not interested (detail card) share status 'skipped'. */}
                      <Tag tone={STATUS_TONE[ev.status] ?? 'neutral'}>{t(tombLabel(ev))}</Tag>
                      {ev.statusReason && ev.status !== 'skipped' ? <span>{t(`reason.${ev.statusReason}`)}</span> : null}
                      <span>{formatDateTime(ev.statusAt ?? ev.createdAt, localeId)}</span>
                    </span>
                  </div>
                </li>
              ))}
            </ul>
            <nav className="tda-pager" aria-label={t('tomb.pager')}>
              <Button size="sm" variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>{t('tomb.prev')}</Button>
              <span className="tda-small tda-muted">{t('tomb.page', { page: page + 1, pages, count: total })}</span>
              <Button size="sm" variant="ghost" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>{t('tomb.next')}</Button>
            </nav>
          </>
        )}
      </AsyncBlock>
      <div className="tda-inline-form tda-purge">
        <label htmlFor={dateId} className="tda-small">{t('tomb.purgeBefore')}</label>
        <input id={dateId} type="date" className="tda-input" value={purgeDate} max={todayInputValue()} onChange={e => setPurgeDate(e.target.value)} />
        <Button size="sm" variant="danger" disabled={!purgeDate || purgeState.phase === 'saving'} onClick={purge}>{t('tomb.purge')}</Button>
        <span className="tda-save" role="status" aria-live="polite" data-phase={purgeState.phase}>
          {purgeState.phase === 'error' ? t('common.actionFailed', { message: err(purgeState.error) }) : purged !== null ? tc(t, 'tomb.purged', purged) : ''}
        </span>
      </div>
    </div>
  )
}
