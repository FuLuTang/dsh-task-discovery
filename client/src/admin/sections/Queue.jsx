// Active suggestions per list (global + each workspace): reorder, move to another list,
// close. Below: tombstone search and purge.

import { useState } from 'react'
import { ChevronGlyph } from '../../ui/Icon.jsx'
import { adminApi } from '../api.js'
import { useAdmin } from '../context.js'
import { formatRelative, tc } from '../format.js'
import { useNow, useResource, useSaveState } from '../hooks.js'
import { moveAcross, moveWithin, queueScopes } from '../queue-ops.js'
import { Button, Select } from '../controls/basic.jsx'
import { AsyncBlock, Section } from '../controls/layout.jsx'
import { linksAsText } from '../log-text.js'
import { Icon, TrashGlyph } from '../../ui/Icon.jsx'
import { Tombstones } from './Tombstones.jsx'

export function Queue({ defaultOpen }) {
  const { t } = useAdmin()
  return (
    <Section title={t('q.title')} description={t('q.desc')} defaultOpen={defaultOpen}>
      <QueueLists />
      <Tombstones />
    </Section>
  )
}

function QueueLists() {
  const { t, err, rev } = useAdmin()
  const queue = useResource(adminApi.queue, { rev })
  const workspaces = useResource(adminApi.workspaces, { rev })
  const config = useResource(adminApi.config, { rev })
  const channels = useResource(adminApi.channels, { rev })
  const [save, run] = useSaveState()
  const [showEmpty, setShowEmpty] = useState(false)

  const listCap = Number.isFinite(config.data?.listCap) ? config.data.listCap : 6
  const channelIcons = new Map((channels.data?.channels ?? []).map(c => [c.id, c.icon]))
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
            {scopes.filter(scope => scope.scope === 'global' || scope.events.length > 0 || showEmpty).map(scope => (
              <QueueList
                key={scope.scope}
                scope={scope}
                title={titleOf(scope)}
                scopes={scopes}
                titleOf={titleOf}
                listCap={listCap}
                channelIcons={channelIcons}
                putList={putList}
                reload={queue.reload}
              />
            ))}
            {/* Workspaces with nothing queued fold into one line (0.3 review, round 2). */}
            {(() => {
              const empty = scopes.filter(scope => scope.scope !== 'global' && scope.events.length === 0).length
              return empty > 0 ? (
                <button type="button" className="tda-disclosure tda-queue-empty" aria-expanded={showEmpty} onClick={() => setShowEmpty(v => !v)}>
                  <ChevronGlyph className="tda-section-chevron" size={12} />
                  {showEmpty ? t('q.emptyRestHide') : t('q.emptyRest', { count: empty })}
                </button>
              ) : null
            })()}
          </div>
        )
      }}
    </AsyncBlock>
  )
}

function QueueList({ scope, title, scopes, titleOf, listCap, channelIcons, putList, reload }) {
  const { t, err, localeId, actions } = useAdmin()
  const now = useNow()
  const [closeState, runClose] = useSaveState()
  const ids = scope.events.map(e => e.id)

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
    <div className="tda-queue-list">
      <div className="tda-subhead">
        <span className="tda-subhead-title">{title}</span>
        <span className="tda-section-count">{t('q.count', { count: ids.length, cap: listCap })}</span>
      </div>
      {closeState.phase === 'error' ? <p className="tda-inline-error tda-small" role="alert">{t('common.actionFailed', { message: err(closeState.error) })}</p> : null}
      {ids.length === 0 ? <p className="tda-state">{t('q.empty')}</p> : (
        <ol className="tda-list">
          {scope.events.map((event, index) => {
            const targets = scopes.filter(s => s.scope !== scope.scope)
            return (
              <li key={event.id} className="tda-item">
                <div className="tda-item-line">
                  <span className="tda-item-icon"><Icon name={event.icon} fallback={channelIcons.get(event.channelId)} size={16} /></span>
                  <div className="tda-item-main">
                    <span className="tda-item-title-text">{linksAsText(event.title)}</span>
                    <span className="tda-item-meta">
                      <span>{t('q.created', { time: formatRelative(event.createdAt, now, localeId) })}</span>
                      <span>{t('q.verified', { time: formatRelative(event.verifiedAt, now, localeId) })}</span>
                      <span>{event.shownDays > 0 ? tc(t, 'q.shownDays', event.shownDays) : t('q.neverShown')}</span>
                    </span>
                  </div>
                  {/* Fixed-width controls in a fixed order (↑ ↓ move remove), so every row's
                      buttons line up in columns (round 3). */}
                  <div className="tda-btn-row tda-queue-actions">
                    <Button size="sm" variant="ghost" disabled={index === 0} onClick={() => reorder(index, index - 1)} aria-label={t('q.up', { title: linksAsText(event.title) })}>↑</Button>
                    <Button size="sm" variant="ghost" disabled={index === ids.length - 1} onClick={() => reorder(index, index + 1)} aria-label={t('q.down', { title: linksAsText(event.title) })}>↓</Button>
                    {targets.length > 0 ? (
                      <Select
                        className="tda-queue-move"
                        value=""
                        label={t('q.moveLabel', { title: linksAsText(event.title) })}
                        options={[
                          { value: '', label: t('q.moveTo') },
                          ...targets.map(s => ({
                            value: s.scope,
                            label: s.events.length >= listCap ? t('q.targetFull', { name: titleOf(s) }) : titleOf(s),
                            disabled: s.events.length >= listCap,
                          })),
                        ]}
                        onChange={(value) => { if (value) move(event, value) }}
                      />
                    ) : <span className="tda-queue-move" aria-hidden="true" />}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="tda-queue-remove"
                      onClick={() => close(event)}
                      title={t('q.close')}
                      aria-label={`${t('q.close')}${t('common.listSep')}${linksAsText(event.title)}`}
                    >
                      <TrashGlyph size={15} />
                    </Button>
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
