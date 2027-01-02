// Current and handled suggestions share one view; load history only on request.

import { useEffect, useId, useRef, useState } from 'react'
import { adminApi } from '../api.js'
import { useAdmin } from '../context.js'
import { formatRelative, tc } from '../format.js'
import { useNow, useResource, useSaveState } from '../hooks.js'
import { moveAcross, moveWithin, queueScopes } from '../queue-ops.js'
import { Button, IconButton, Select } from '../controls/basic.jsx'
import { AsyncBlock, Section } from '../controls/layout.jsx'
import { Icon } from '../../ui/Icon.jsx'
import { plainTitle } from '../../dock/inline-links.js'
import { channelDisplayName } from '../../i18n/channel-name.js'
import { watchLayer } from '../../ui/overlay.js'
import { Tombstones } from './Tombstones.jsx'

export function Queue({ queue }) {
  const { t } = useAdmin()
  const [handled, setHandled] = useState(false)
  return (
    <section className="tda-queue-view" aria-label={t('q.title')}>
      <header className="tda-queue-head">
        <h4 className="tda-section-title">{t('q.title')}</h4>
        <div className="tda-queue-switch" role="group" aria-label={t('q.title')}>
          <Button size="sm" aria-pressed={!handled} onClick={() => setHandled(false)}>{t('q.current')}</Button>
          <Button size="sm" aria-pressed={handled} onClick={() => setHandled(true)}>{t('q.handled')}</Button>
        </div>
      </header>
      {handled ? <Tombstones /> : <QueueLists queue={queue} />}
    </section>
  )
}

function QueueLists({ queue }) {
  const { t, err, rev } = useAdmin()
  const workspaces = useResource(adminApi.workspaces, { rev })
  const config = useResource(adminApi.config, { rev })
  const channels = useResource(adminApi.channels, { rev })
  const [save, run] = useSaveState()

  const listCap = Number.isFinite(config.data?.listCap) ? config.data.listCap : 6
  const byChannel = new Map((channels.data?.channels ?? []).map(c => [c.id, c]))
  const titleOf = scope => (scope.scope === 'global' ? t('q.global') : t('q.workspace', { name: scope.title }))

  /** PUT one list; optimistic, rolled back on failure. */
  const putList = (scope, eventIds, moved) => run(async () => {
    const before = queue.data
    queue.setData((d) => {
      if (!d) return d
      const all = [...(d.global ?? []), ...Object.values(d.workspaces ?? {}).flat()]
      const byId = new Map(all.map(e => [e.id, e]))
      const strip = list => (moved ? list.filter(e => e.id !== moved) : list)
      const nextList = eventIds.map(id => byId.get(id)).filter(Boolean)
      const workspacesNext = {}
      for (const [k, v] of Object.entries(d.workspaces ?? {})) workspacesNext[k] = k === scope ? nextList : strip(v)
      if (scope !== 'global' && !(scope in workspacesNext)) workspacesNext[scope] = nextList
      return { global: scope === 'global' ? nextList : strip(d.global ?? []), workspaces: workspacesNext }
    })
    try {
      await adminApi.putQueue(scope, eventIds)
      queue.reload()
    } catch (error) {
      queue.setData(before)
      throw error
    }
  })

  return (
    <AsyncBlock resource={queue} t={t} errorText={err}>
      {(data) => {
        const scopes = queueScopes(data, workspaces.data?.workspaces ?? [])
        return (
          <div className="tda-queue">
            {save.phase === 'error' ? <p className="tda-inline-error tda-small" role="alert">{t('common.actionFailed', { message: err(save.error) })}</p> : null}
            {scopes.map(scope => (
              <QueueList
                key={scope.scope}
                scope={scope}
                title={titleOf(scope)}
                scopes={scopes}
                titleOf={titleOf}
                listCap={listCap}
                byChannel={byChannel}
                putList={putList}
                reload={queue.reload}
              />
            ))}
          </div>
        )
      }}
    </AsyncBlock>
  )
}

function QueueList({ scope, title, scopes, titleOf, listCap, byChannel, putList, reload }) {
  const { t, err, localeId, actions } = useAdmin()
  const now = useNow()
  const [closeState, runClose] = useSaveState()
  const ids = scope.events.map(e => e.id)
  const targets = scopes.filter(s => s.scope !== scope.scope)

  const reorder = (from, to) => {
    const next = moveWithin(ids, from, to)
    if (next !== ids) void putList(scope.scope, next, null)
  }
  const move = (event, targetScope) => {
    const target = scopes.find(s => s.scope === targetScope)
    if (!target) return
    const res = moveAcross(target.events.map(e => e.id), event.id, listCap)
    if (!res.ok) return
    void putList(targetScope, res.eventIds, event.id)
  }
  // No confirmation, like the × above the composer.
  const close = async (event) => {
    const done = await runClose(() => adminApi.closeEvent(event.id))
    if (done) {
      reload()
      actions.refreshDock()
    }
  }

  return (
    <div className="tda-queue-list" key={ids.length ? 'filled' : 'empty'}>
      <Section title={title} defaultOpen={ids.length > 0} count={t('q.count', { count: ids.length, cap: listCap })}>
      {closeState.phase === 'error' ? <p className="tda-inline-error tda-small" role="alert">{t('common.actionFailed', { message: err(closeState.error) })}</p> : null}
      {ids.length === 0 ? <p className="tda-state">{t('q.empty')}</p> : (
        <ol className="tda-list tda-queue-entries">
          {scope.events.map((event, index) => {
            const channel = byChannel.get(event.channelId)
            const source = channelDisplayName(channel, t)
            const title = plainTitle(event.title)
            const detail = event.detail || event.prompt
            return (
              <li key={event.id} className="tda-inset tda-queue-entry">
                <div className="tda-queue-copy">
                  <strong><Icon name={event.icon} fallback={channel?.icon} size={18} /><span>{title}</span></strong>
                  {detail && detail !== title && <span className="tda-queue-summary">{detail}</span>}
                  <div className="tda-item-meta">
                    {source && <span>{source}</span>}
                    <span>{event.verifiedAt ? t('q.verified', { time: formatRelative(event.verifiedAt, now, localeId) })
                      : t('q.created', { time: formatRelative(event.createdAt, now, localeId) })}</span>
                  </div>
                </div>
                <QueueActions event={event} title={title} now={now} busy={closeState.phase === 'saving'} onClose={() => close(event)}>
                  {targets.length > 0 && <Select value="" label={t('q.moveLabel', { title })}
                    options={[{ value: '', label: t('q.moveTo') }, ...targets.map(s => ({
                      value: s.scope,
                      label: s.events.length >= listCap ? t('q.targetFull', { name: titleOf(s) }) : titleOf(s),
                      disabled: s.events.length >= listCap,
                    }))]} onChange={value => { if (value) move(event, value) }} />}
                </QueueActions>
                <div className="tda-queue-order">
                  <IconButton disabled={index === 0} onClick={() => reorder(index, index - 1)} label={t('q.up', { title })}><OrderArrow /></IconButton>
                  <IconButton disabled={index === ids.length - 1} onClick={() => reorder(index, index + 1)} label={t('q.down', { title })}><OrderArrow down /></IconButton>
                </div>
              </li>
            )
          })}
        </ol>
      )}
      </Section>
    </div>
  )
}

function OrderArrow({ down }) {
  return <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 20V4m-7 7 7-7 7 7" transform={down ? 'rotate(180 12 12)' : undefined} />
  </svg>
}

function QueueActions({ event, title, now, busy, onClose, children }) {
  const { t, localeId } = useAdmin()
  const [open, setOpen] = useState(false)
  const trigger = useRef(null)
  const panel = useRef(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    return watchLayer(panel.current, {
      anchor: trigger.current,
      outside: () => setOpen(false),
      escape: () => { setOpen(false); trigger.current?.focus({ preventScroll: true }) },
    })
  }, [open])
  return <>
    <div className="tda-queue-actions">
      {children}
      <IconButton ref={trigger} className="tda-queue-more" label={t('q.more', { title })}
        aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>⋯</IconButton>
    </div>
    {open && <div ref={panel} id={id} className="tda-queue-extra" role="group" aria-label={t('q.more', { title })}>
      <div className="tda-item-meta">
        {event.verifiedAt ? <span>{t('q.created', { time: formatRelative(event.createdAt, now, localeId) })}</span> : null}
        <span>{event.shownDays > 0 ? tc(t, 'q.shownDays', event.shownDays) : t('q.neverShown')}</span>
        <Button size="sm" variant="danger" disabled={busy} onClick={onClose}>{t('q.close')}</Button>
      </div>
    </div>}
  </>
}
