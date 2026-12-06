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
import { DELETE_CONSEQUENCES, channelCard, deleteOutcome, shouldRefocusAfterDelete } from '../channel-card.js'
import { ChannelEditor } from './ChannelEditor.jsx'

export function Channels({ defaultOpen, reveal }) {
  const { t } = useAdmin()
  return (
    <Section title={t('ch.title')} description={t('ch.desc')} defaultOpen={defaultOpen} reveal={reveal} count={null}>
      <ChannelList />
    </Section>
  )
}

/** Latest script run of a channel: the script with the newest lastRunAt. */
export function lastRun(channel) {
  let latest = null
  for (const script of channel.scripts ?? []) {
    if (Number.isFinite(script.lastRunAt) && (!latest || script.lastRunAt > latest.lastRunAt)) latest = script
  }
  return latest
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
          <ul className="tda-card-grid">
            {data.channels.map(channel => (
              <ChannelCard
                key={channel.id}
                channel={channel}
                onOpen={() => { clearNotice(); setEditing(channel.id) }}
                patchLocal={patchLocal}
                removeLocal={removeLocal}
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
          returnFocus={() => cardButtons.current.get(current.id) ?? newButton.current}
        >
          {channelCard(current).manual ? <p className="tda-manual-note">{t('ch.manualNote')}</p> : null}
          <ChannelEditor channel={current} patchLocal={patchLocal} removeLocal={removeLocal} resource={resource} />
        </Dialog>
      ) : null}
    </>
  )
}

function sessionText(t, state) {
  return knownText(t, `ch.session.${state}`, '')
}

function ChannelCard({ channel, onOpen, patchLocal, removeLocal, onNotice, buttonRef }) {
  const { t, err, localeId, actions, confirm } = useAdmin()
  const now = useNow()
  const [save, run] = useSaveState()
  const [removing, runRemove] = useSaveState()
  const card = channelCard(channel, t)
  const latest = lastRun(channel)
  const scriptCount = channel.scripts?.length ?? 0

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

  const remove = async () => {
    const ok = await confirm({
      title: t('ch.deleteConfirm.title', { name: card.title }),
      list: DELETE_CONSEQUENCES.map(key => t(key)),
      confirm: t('common.delete'),
      cancel: t('common.cancel'),
      danger: true,
    })
    if (!ok) return
    onNotice(null)
    await runRemove(async () => {
      const res = await adminApi.deleteChannel(channel.id)
      const outcome = deleteOutcome(res)
      onNotice(outcome ? t(`ch.deleteOutcome.${outcome}`, { name: card.title }) : null)
      removeLocal(channel.id)
      actions.refreshDock()
    })
  }

  let runText
  if (card.builtin) runText = t('ch.builtinProbe')
  else if (scriptCount === 0) runText = t('ch.noScripts')
  else if (!latest) runText = tc(t, 'ch.scriptsNeverRun', scriptCount)
  else if (latest.lastError) runText = tc(t, 'ch.scriptsLastError', scriptCount, { error: latest.lastError })
  else runText = tc(t, 'ch.scriptsLastOk', scriptCount, { time: formatRelative(latest.lastRunAt, now, localeId) })
  const session = sessionText(t, card.sessionState)

  return (
    <li
      className="tda-ch-card"
      data-enabled={card.enabled ? 'true' : 'false'}
      data-failing={card.failing === 'streak' ? 'true' : undefined}
    >
      {/* The whole card opens the editor; the switch and delete sit above this button. */}
      <button
        ref={buttonRef}
        type="button"
        className="tda-ch-card-hit"
        onClick={onOpen}
        aria-label={[
          t('ch.editLabel', { name: card.title }),
          card.enabled ? null : t('ch.disabledTag'),
          card.manual ? t('ch.manualA11y') : null,
        ].filter(Boolean).join(t('common.listSep'))}
      />
      <div className="tda-ch-card-head">
        <span className="tda-ch-card-icon"><Icon name={channel.icon} size={18} /></span>
        <span className="tda-ch-card-name">{card.title}</span>
        {card.builtin ? <Tag tone="info">{t('ch.builtin')}</Tag> : null}
        {!card.enabled ? <Tag>{t('ch.disabledTag')}</Tag> : null}
      </div>
      <div className="tda-ch-card-meta">
        <span data-error={latest?.lastError ? 'true' : undefined}>{runText}</span>
        <span className="tda-ch-card-tags">
          {card.failing === 'streak'
            ? <Tag tone="error">{t('ch.failStreak', { count: channel.failStreak })}</Tag>
            : card.failing === 'once' ? <Tag tone="warn">{t('ch.failedOnce')}</Tag> : null}
          {channel.pendingCount > 0 ? <span>{tc(t, 'ch.pending', channel.pendingCount)}</span> : null}
          <span>{channel.lastWakeAt ? t('ch.lastWake', { time: formatRelative(channel.lastWakeAt, now, localeId) }) : t('ch.neverWoken')}</span>
        </span>
        {session ? <span data-session={card.sessionState}>{session}</span> : null}
        {Array.isArray(channel.warnings) && channel.warnings.length > 0
          ? channel.warnings.map((w, i) => (
            <span key={`${w?.code}-${i}`} className="tda-ch-card-warn">{knownText(t, `ch.warning.${w?.code}`, w?.message || String(w?.code ?? ''))}</span>
          ))
          : null}
      </div>
      <div className="tda-ch-card-foot">
        <Switch checked={card.enabled} onChange={setEnabled} label={t('ch.enabledLabel', { name: card.title })} />
        {card.manual ? <span className="tda-manual-mark" title={t('ch.manualHint')}>{t('ch.manual')}</span> : null}
        <SaveState state={save.phase === 'error' ? save : removing.phase === 'error' ? removing : save} t={t} errorText={err} />
        {card.canDelete ? (
          <Button
            size="sm"
            variant="ghost"
            className="tda-ch-card-delete"
            onClick={remove}
            disabled={removing.phase === 'saving'}
            aria-label={t('ch.deleteLabel', { name: card.title })}
          >
            {t('common.delete')}
          </Button>
        ) : null}
      </div>
    </li>
  )
}

function NewChannel({ onCreated, onStart, buttonRef }) {
  const { t, err, actions, frozen } = useAdmin()
  // "New channel" hands the job to the main conversation: open it with a starting sentence in its
  // composer (not sent). The name form below stays for a later use; nothing opens it now.
  const [asking, ask] = useSaveState()
  const askMain = () => {
    onStart?.()
    void ask(async () => {
      let res
      try {
        res = await adminApi.openMain()
      } catch (error) {
        if (error?.status === 404) throw new Error(t('main.openDisabled'))
        throw error
      }
      if (!res?.sessionId || typeof actions.openWithDraft !== 'function' || !(await actions.openWithDraft(res.sessionId, t('ch.newPrompt')))) {
        throw new Error(t('banner.openUnsupported'))
      }
    })
  }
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
        <Button
          ref={buttonRef}
          size="sm"
          onClick={askMain}
          disabled={frozen || asking.phase === 'saving'}
          title={frozen ? t('main.openDisabled') : undefined}
        >
          {t('ch.new')}
        </Button>
        {frozen ? <span className="tda-small tda-muted">{t('main.openDisabled')}</span> : null}
        <SaveState state={asking} t={t} errorText={err} />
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
