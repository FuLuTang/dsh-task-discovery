// Channels as a grid of small cards (REVISION-4): icon + name, two or three lines of facts, and
// at the bottom the enable switch (with a "Manual" mark when the user flipped it) and delete.
// A disabled channel has a dashed border, a grey icon and a "Disabled" tag. Clicking the card
// opens its editor in a dialog. The built-in conversation channel cannot be deleted.

import { useEffect, useId, useRef, useState } from 'react'
import { Icon } from '../../ui/Icon.jsx'
import { adminApi } from '../api.js'
import { useAdmin } from '../context.js'
import { formatRelative, knownText, tc } from '../format.js'
import { useNow, useResource, useSaveState } from '../hooks.js'
import { Button, SaveState, Switch, Tag } from '../controls/basic.jsx'
import { AsyncBlock, Section } from '../controls/layout.jsx'
import { Dialog } from '../controls/Dialog.jsx'
import { DELETE_CONSEQUENCES, channelCard, channelStatus, deleteOutcome, shouldRefocusAfterDelete } from '../channel-card.js'
import { ChannelEditor } from './ChannelEditor.jsx'

export function Channels({ defaultOpen, reveal }) {
  const { t } = useAdmin()
  return (
    <Section title={t('ch.title')} description={t('ch.desc')} defaultOpen={defaultOpen} reveal={reveal} count={null}>
      <ChannelList />
    </Section>
  )
}

function ChannelList() {
  const { t, err, rev, Portal } = useAdmin()
  const resource = useResource(adminApi.channels, { rev })
  const [editing, setEditing] = useState(null)
  const [notice, setNotice] = useState(null)
  // Card buttons by channel id, and the "New channel" button: focus targets after delete / close.
  const cardButtons = useRef(new Map())
  const newButton = useRef(null)
  const focusAfter = useRef(null)
  const focusAfterDelete = useRef(null)

  const patchLocal = (id, next) => resource.setData(d => ({ ...d, channels: d.channels.map(c => (c.id === id ? { ...c, ...next } : c)) }))
  const removeLocal = (id) => {
    // Focus the neighbouring card (next, else previous), else "New channel", once it re-renders,
    // but only if focus is lost with the card: still inside it, or already back on <body>.
    // A user who moved on (another field, another card) keeps their focus.
    const ids = (resource.data?.channels ?? []).map(c => c.id)
    const at = ids.indexOf(id)
    const card = cardButtons.current.get(id)?.closest('.tda-ch-card')
    if (shouldRefocusAfterDelete(document.activeElement, card)) focusAfter.current = ids[at + 1] ?? ids[at - 1] ?? '__new__'
    resource.setData(d => ({ ...d, channels: d.channels.filter(c => c.id !== id) }))
  }
  useEffect(() => {
    const target = focusAfter.current
    if (!target) return
    focusAfter.current = null
    const el = target === '__new__' ? newButton.current : cardButtons.current.get(target)
    el?.focus()
  })
  const current = editing ? resource.data?.channels?.find(c => c.id === editing) : null
  const clearNotice = () => setNotice(null)

  return (
    <>
      {notice ? (
        <p className="tda-inline-warn tda-small tda-inline-gap" role="status">
          <span>{notice}</span>
          <button type="button" className="tda-link" onClick={clearNotice}>{t('common.dismissNotice')}</button>
        </p>
      ) : null}
      <AsyncBlock
        resource={resource}
        t={t}
        errorText={err}
        isEmpty={data => !data?.channels?.length}
        empty={t('ch.empty')}
      >
        {data => (
          <ul className="tda-ch-list">
            {data.channels.map(channel => (
              <ChannelCard
                key={channel.id}
                channel={channel}
                onOpen={() => { clearNotice(); focusAfterDelete.current = null; setEditing(channel.id) }}
                patchLocal={patchLocal}
                onNotice={setNotice}
                buttonRef={(el) => { if (el) cardButtons.current.set(channel.id, el); else cardButtons.current.delete(channel.id) }}
              />
            ))}
          </ul>
        )}
      </AsyncBlock>
      <NewChannel
        buttonRef={newButton}
        onStart={clearNotice}
        onCreated={(channel) => {
          resource.setData(d => ({ ...(d ?? {}), channels: [...(d?.channels ?? []), channel] }))
          setEditing(channel.id)
        }}
      />
      {current ? (
        <Dialog
          Portal={Portal}
          title={t('ch.editTitle', { name: channelCard(current, t).title })}
          closeLabel={t('common.close')}
          onClose={() => setEditing(null)}
          returnFocus={() => cardButtons.current.get(focusAfterDelete.current ?? current.id) ?? newButton.current}
        >
          {channelCard(current).manual ? <p className="tda-manual-note">{t('ch.manualNote')}</p> : null}
          <ChannelEditor channel={current} patchLocal={patchLocal} removeLocal={removeLocal} resource={resource} />
          <DeleteChannel
            channel={current}
            onDeleted={(message) => {
              // Focus goes to the neighbouring row (next, else previous), else "New channel".
              const ids = (resource.data?.channels ?? []).map(c => c.id)
              const at = ids.indexOf(current.id)
              focusAfterDelete.current = ids[at + 1] ?? ids[at - 1] ?? null
              setNotice(message)
              setEditing(null)
              resource.setData(d => ({ ...d, channels: d.channels.filter(c => c.id !== current.id) }))
            }}
          />
        </Dialog>
      ) : null}
    </>
  )
}

function ChannelCard({ channel, onOpen, patchLocal, onNotice, buttonRef }) {
  const { t, err, localeId, actions } = useAdmin()
  const now = useNow()
  const [save, run] = useSaveState()
  const card = channelCard(channel, t)
  const status = channelStatus(channel)

  const setEnabled = enabled => run(async () => {
    onNotice(null)
    const before = { enabled: channel.enabled, enabledBy: channel.enabledBy }
    patchLocal(channel.id, { enabled, enabledBy: 'user' })
    try {
      const next = await adminApi.setChannelEnabled(channel.id, enabled)
      if (next?.id) patchLocal(channel.id, next)
      actions.refreshDock()
    } catch (error) {
      patchLocal(channel.id, before)
      throw error
    }
  })

  const statusText = status
    ? (status.tone === 'pending'
      ? tc(t, status.key, status.params.count)
      : t(status.key, { ...status.params, time: status.at ? formatRelative(status.at, now, localeId) : '' }))
    : null
  const warnings = Array.isArray(channel.warnings) ? channel.warnings : []

  return (
    <li
      className="tda-ch-card"
      data-enabled={card.enabled ? 'true' : 'false'}
      data-tone={status?.tone ?? 'off'}
    >
      {/* The whole row opens the editor (edit, run, delete); the switch sits above this button. */}
      <button
        ref={buttonRef}
        type="button"
        className="tda-ch-card-hit"
        onClick={onOpen}
        aria-label={[
          t('ch.editLabel', { name: card.title }),
          card.enabled ? statusText : t('ch.disabledTag'),
          card.manual ? t('ch.manualA11y') : null,
        ].filter(Boolean).join(t('common.listSep'))}
      />
      <span className="tda-ch-card-icon" aria-hidden="true"><Icon name={channel.icon} size={16} /></span>
      <span className="tda-ch-card-text">
        <span className="tda-ch-card-head">
          <span className="tda-ch-card-name">{card.title}</span>
          {card.builtin ? <Tag tone="info">{t('ch.builtin')}</Tag> : null}
          {!card.enabled ? <Tag>{t('ch.disabledTag')}</Tag> : null}
        </span>
        {statusText ? <span className="tda-ch-card-status" data-tone={status.tone}>{statusText}</span> : null}
        {warnings.map((w, k) => (
          <span key={`${w?.code}-${k}`} className="tda-ch-card-status" data-tone="warn">{knownText(t, `ch.warning.${w?.code}`, w?.message || String(w?.code ?? ''))}</span>
        ))}
      </span>
      <span className="tda-ch-card-switch">
        <SaveState state={save} t={t} errorText={err} />
        <Switch checked={card.enabled} onChange={setEnabled} label={t('ch.enabledLabel', { name: card.title })} />
      </span>
    </li>
  )
}

/** Delete, inside the editor: a rare action, kept out of the list. */
function DeleteChannel({ channel, onDeleted }) {
  const { t, err, actions, confirm } = useAdmin()
  const [removing, runRemove] = useSaveState()
  const card = channelCard(channel, t)
  if (!card.canDelete) return null
  const remove = async () => {
    const ok = await confirm({
      title: t('ch.deleteConfirm.title', { name: card.title }),
      list: DELETE_CONSEQUENCES.map(key => t(key)),
      confirm: t('common.delete'),
      cancel: t('common.cancel'),
      danger: true,
    })
    if (!ok) return
    await runRemove(async () => {
      const res = await adminApi.deleteChannel(channel.id)
      const outcome = deleteOutcome(res)
      onDeleted(outcome ? t(`ch.deleteOutcome.${outcome}`, { name: card.title }) : null)
      actions.refreshDock()
    })
  }
  return (
    <div className="tda-ch-danger">
      <Button size="sm" variant="ghost" className="tda-ch-delete" onClick={remove} disabled={removing.phase === 'saving'}>
        {t('ch.delete')}
      </Button>
      <span className="tda-muted tda-small">{t('ch.deleteHint')}</span>
      <SaveState state={removing} t={t} errorText={err} />
    </div>
  )
}

function NewChannel({ onCreated, onStart, buttonRef }) {
  const { t, err } = useAdmin()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [save, run] = useSaveState()
  const inputId = useId()

  const create = () => {
    const trimmed = name.trim()
    if (!trimmed) return
    void run(async () => {
      const channel = await adminApi.createChannel({
        name: trimmed,
        icon: 'lightbulb',
        instructions: '',
        scripts: [],
        tools: [],
        shell: false,
        passEnv: [],
        writablePaths: [],
        model: null,
        minWakeIntervalMin: 0,
        enabled: true,
      })
      setName('')
      setAdding(false)
      if (channel?.id) onCreated(channel)
    })
  }

  if (!adding) {
    return (
      <div className="tda-after-list">
        <Button ref={buttonRef} size="sm" onClick={() => { onStart?.(); setAdding(true) }}>{t('ch.new')}</Button>
      </div>
    )
  }
  return (
    <div className="tda-after-list tda-inline-form">
      <label htmlFor={inputId} className="tda-small">{t('ch.newName')}</label>
      <input
        id={inputId}
        className="tda-input"
        value={name}
        autoFocus
        onChange={e => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) create()
          if (e.key === 'Escape') setAdding(false)
        }}
      />
      <Button size="sm" variant="primary" disabled={!name.trim() || save.phase === 'saving'} onClick={create}>{t('ch.create')}</Button>
      <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>{t('common.cancel')}</Button>
      <SaveState state={save} t={t} errorText={err} />
    </div>
  )
}
