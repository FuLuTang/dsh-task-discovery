// Expanded editor of one channel. Each field saves on its own (blur / change) with an
// optimistic update and rollback; scripts save as a whole list.

import { useId, useState } from 'react'
import { Icon } from '../../ui/Icon.jsx'
import { adminApi } from '../api.js'
import { useAdmin } from '../context.js'
import { formatRelative, knownText, tc } from '../format.js'
import { channelOpenTarget } from '../channel-open.js'
import { channelDisplayName } from '../../i18n/channel-name.js'
import { notStartedKey } from '../reasons.js'
import { useExternalChange, useNow, useResource, useSaveState } from '../hooks.js'
import {
  formatArgv, formatList, invalidEnvNames, invalidPaths, modelKey, newScriptId, parseArgv, parseList, toolsFor, toolsMode,
} from '../validate.js'
import { Button, SaveState, Select, Switch } from '../controls/basic.jsx'
import { FieldRow } from '../controls/layout.jsx'
import { NumberField } from '../controls/NumberField.jsx'
import { TextField } from '../controls/TextField.jsx'
import { ModelPicker } from './ModelPicker.jsx'

/** Field label for the status bar, from the first key of a patch. */
const FIELD_LABEL = {
  name: 'ch.field.name',
  icon: 'ch.field.icon',
  instructions: 'ch.field.instructions',
  scripts: 'ch.field.scripts',
  tools: 'ch.field.tools',
  shell: 'ch.field.shell',
  passEnv: 'ch.field.passEnv',
  writablePaths: 'ch.field.writablePaths',
  model: 'ch.field.model',
  minWakeIntervalMin: 'field.minWakeIntervalMin.label',
}

export function ChannelEditor({ channel, patchLocal, removeLocal }) {
  const { t, err, actions, confirm } = useAdmin()
  const [save, run] = useSaveState()
  const [lastField, setLastField] = useState(null)
  const models = useResource(adminApi.models)
  const [modelSynced, expectModel] = useExternalChange(modelKey(channel.model ?? null))
  const builtin = channel.builtin === 'conversation'

  /** Save a patch; resolves on success, rejects on failure (after rollback). */
  const write = patch => (setLastField(Object.keys(patch)[0] ?? null), run(async () => {
    const before = {}
    for (const key of Object.keys(patch)) before[key] = channel[key]
    patchLocal(channel.id, patch)
    try {
      const next = await adminApi.putChannel(channel.id, patch)
      if (next?.id) patchLocal(channel.id, next)
      actions.refreshDock()
    } catch (error) {
      patchLocal(channel.id, before)
      throw error
    }
  })).then((ok) => { if (!ok) throw new Error('save failed') })

  const setShell = async (shell) => {
    if (shell) {
      const ok = await confirm({
        title: t('ch.shellConfirm.title', { name: channelDisplayName(channel, t) || channel.id }),
        body: t('ch.shellConfirm.body'),
        confirm: t('ch.shellConfirm.ok'),
        cancel: t('common.cancel'),
        danger: true,
      })
      if (!ok) return
    }
    void write({ shell }).catch(() => {})
  }

  const required = text => (text.trim() ? { ok: true, value: text.trim() } : { ok: false, message: t('validate.required') })

  return (
    <div className="tda-editor">
      <div className="tda-rows">
        <FieldRow
          label={t('ch.field.name')}
          render={ids => <TextField value={channel.name ?? ''} parse={required} onCommit={name => write({ name })} labelledBy={ids.labelId} />}
        />
        <FieldRow
          label={t('ch.field.icon')}
          description={t('ch.field.iconHint')}
          render={ids => (
            <span className="tda-icon-input">
              <span className="tda-icon-preview"><Icon name={channel.icon} size={16} /></span>
              <TextField value={channel.icon ?? ''} parse={required} onCommit={icon => write({ icon })} labelledBy={ids.labelId} describedBy={ids.descId} width={160} />
            </span>
          )}
        />
        <FieldRow
          stacked
          label={t('ch.field.instructions')}
          description={t('ch.field.instructionsHint')}
          render={ids => (
            <TextField value={channel.instructions ?? ''} multiline rows={4} onCommit={instructions => write({ instructions })} labelledBy={ids.labelId} describedBy={ids.descId} />
          )}
        />
        <FieldRow
          stacked
          label={t('ch.field.scripts')}
          description={builtin ? t('ch.script.builtinNone') : t('ch.field.scriptsHint')}
          render={() => (builtin ? null : <ScriptsEditor channel={channel} write={write} />)}
        />
        <FieldRow
          stacked
          label={t('ch.field.tools')}
          render={ids => <ToolsEditor channel={channel} write={write} ids={ids} />}
        />
        <FieldRow
          label={t('ch.field.shell')}
          description={t('ch.field.shellHint')}
          render={ids => <Switch checked={!!channel.shell} onChange={(shell) => { void setShell(shell) }} labelledBy={ids.labelId} describedBy={ids.descId} />}
        />
        <FieldRow
          stacked
          label={t('ch.field.passEnv')}
          description={t('ch.field.passEnvHint')}
          render={ids => (
            <TextField
              value={formatList(channel.passEnv)}
              multiline
              rows={2}
              monospace
              parse={(text) => {
                const list = parseList(text)
                const bad = invalidEnvNames(list)
                return bad.length ? { ok: false, message: t('validate.env', { names: bad.join(', ') }) } : { ok: true, value: list }
              }}
              onCommit={passEnv => write({ passEnv })}
              labelledBy={ids.labelId}
              describedBy={ids.descId}
            />
          )}
        />
        <FieldRow
          stacked
          label={t('ch.field.writablePaths')}
          description={t('ch.field.writablePathsHint')}
          render={ids => (
            <TextField
              value={formatList(channel.writablePaths)}
              multiline
              rows={2}
              monospace
              parse={(text) => {
                const list = parseList(text)
                const bad = invalidPaths(list)
                return bad.length ? { ok: false, message: t('validate.path', { paths: bad.join(', ') }) } : { ok: true, value: list }
              }}
              onCommit={writablePaths => write({ writablePaths })}
              labelledBy={ids.labelId}
              describedBy={ids.descId}
            />
          )}
        />
        <FieldRow
          label={t('ch.field.model')}
          description={<>{t('ch.field.modelHint')}<span className="tda-sync-note">{t('ch.model.syncNote')}</span></>}
          render={ids => (
            <span className="tda-inline-gap">
              <ModelPicker
                models={models}
                value={channel.model ?? null}
                noneLabel={t('ch.model.default')}
                onChange={(model) => {
                  expectModel([modelKey(model), modelKey(channel.model ?? null)])
                  void write({ model }).catch(() => {})
                }}
                labelledBy={ids.labelId}
                describedBy={ids.descId}
              />
              {modelSynced ? <span className="tda-save tda-synced" role="status">{t('settings.model.synced')}</span> : null}
            </span>
          )}
        />
        {builtin ? null : (
          <FieldRow
            label={t('field.minWakeIntervalMin.label')}
            description={t('field.minWakeIntervalMin.desc')}
            render={ids => (
              <NumberField
                field="minWakeIntervalMin"
                value={channel.minWakeIntervalMin ?? 0}
                t={t}
                labelledBy={ids.labelId}
                describedBy={ids.descId}
                onCommit={minWakeIntervalMin => write({ minWakeIntervalMin })}
              />
            )}
          />
        )}
      </div>
      <ChannelActions channel={channel} />
      {/* Sticks to the bottom of the viewport while the editor scrolls, so the result of the
          last edit stays visible wherever the field was. */}
      <div className="tda-editor-status" data-phase={save.phase}>
        {save.phase === 'idle'
          ? <span className="tda-muted tda-small">{t('ch.status.idle')}</span>
          : (
            <span className="tda-small">
              {lastField && FIELD_LABEL[lastField] ? `${t(FIELD_LABEL[lastField])} · ` : ''}
              <SaveState state={save} t={t} errorText={err} />
            </span>
          )}
      </div>
    </div>
  )
}

/**
 * Tool whitelist: "all tools" (null), "plugin tools only" ([]), or the plugin's tools plus a list.
 * The three are different on purpose; the hint under the field says what each costs.
 */
function ToolsEditor({ channel, write, ids }) {
  const { t } = useAdmin()
  const mode = toolsMode(channel.tools)
  const [draftList, setDraftList] = useState(() => (mode === 'list' ? formatList(channel.tools) : ''))
  // Choosing "listed tools" with nothing typed yet shows the box without saving an empty list
  // (an empty list means "plugin tools only", a different setting).
  const [pendingList, setPendingList] = useState(false)
  const setMode = (next) => {
    if (next === 'list') {
      if (mode !== 'list' && parseList(draftList).length > 0) void write({ tools: toolsFor('list', draftList) }).catch(() => {})
      else if (mode !== 'list') setPendingList(true)
      return
    }
    setPendingList(false)
    if (next !== mode) void write({ tools: toolsFor(next, '') }).catch(() => {})
  }
  const shownMode = pendingList ? 'list' : mode
  const hintId = useId()
  return (
    <span className="tda-tools">
      {/* The hint follows the option shown in the select, not the saved value. */}
      <span id={hintId} className="tda-row-desc">{t(`ch.tools.${shownMode}Hint`)}</span>
      <Select
        value={shownMode}
        labelledBy={ids.labelId}
        describedBy={hintId}
        options={['plugin', 'list', 'all'].map(value => ({ value, label: t(`ch.tools.${value}`) }))}
        onChange={setMode}
      />
      {shownMode === 'list' ? (
        <TextField
          value={mode === 'list' ? formatList(channel.tools) : draftList}
          multiline
          rows={3}
          monospace
          placeholder={t('ch.tools.listPlaceholder')}
          label={t('ch.tools.listLabel')}
          parse={(text) => {
            const list = parseList(text)
            return list.length ? { ok: true, value: list } : { ok: false, message: t('ch.tools.listEmpty') }
          }}
          onCommit={(list) => {
            setDraftList(formatList(list))
            setPendingList(false)
            return write({ tools: list })
          }}
        />
      ) : null}
    </span>
  )
}

function ScriptsEditor({ channel, write }) {
  const { t, localeId } = useAdmin()
  const now = useNow()
  const scripts = channel.scripts ?? []
  const commitScripts = next => write({ scripts: next })
  const update = (index, patch) => commitScripts(scripts.map((s, i) => (i === index ? { ...s, ...patch } : s)))
  const remove = index => { void commitScripts(scripts.filter((_, i) => i !== index)).catch(() => {}) }
  const add = () => {
    void commitScripts([...scripts, { id: newScriptId(), argv: ['node', 'scripts/check.mjs'], mode: 'json', description: '', timeoutSec: 60, progress: null, lastRunAt: null, lastError: null }]).catch(() => {})
  }
  const argvParse = text => {
    const argv = parseArgv(text)
    return argv.length ? { ok: true, value: argv } : { ok: false, message: t('validate.argv') }
  }

  return (
    <div className="tda-scripts">
      {scripts.length === 0 ? <p className="tda-muted tda-small">{t('ch.script.none')}</p> : null}
      {scripts.map((script, index) => (
        <fieldset key={script.id} className="tda-script">
          <legend className="tda-small tda-muted">
            {t('ch.script.legend', { index: index + 1 })}
            {script.lastRunAt ? ` · ${t('ch.script.lastRun', { time: formatRelative(script.lastRunAt, now, localeId) })}` : ''}
          </legend>
          {script.lastError ? <p className="tda-inline-error tda-small">{t('ch.script.error', { error: script.lastError })}</p> : null}
          <div className="tda-script-grid">
            <ScriptField label={t('ch.script.argv')} hint={t('ch.script.argvHint')}>
              {ids => <TextField value={formatArgv(script.argv)} multiline rows={3} monospace parse={argvParse} onCommit={argv => update(index, { argv })} labelledBy={ids.labelId} describedBy={ids.descId} />}
            </ScriptField>
            <ScriptField label={t('ch.script.description')}>
              {ids => <TextField value={script.description ?? ''} onCommit={description => update(index, { description })} labelledBy={ids.labelId} />}
            </ScriptField>
            <ScriptField label={t('ch.script.mode')} hint={t(`ch.script.mode.${script.mode === 'snapshot' ? 'snapshot' : 'json'}Hint`)}>
              {ids => (
                <Select
                  value={script.mode === 'snapshot' ? 'snapshot' : 'json'}
                  labelledBy={ids.labelId}
                  options={[{ value: 'json', label: t('ch.script.mode.json') }, { value: 'snapshot', label: t('ch.script.mode.snapshot') }]}
                  onChange={mode => { void update(index, { mode }).catch(() => {}) }}
                />
              )}
            </ScriptField>
            <ScriptField label={t('ch.script.timeout')}>
              {ids => <NumberField field="timeoutSec" value={script.timeoutSec ?? 60} t={t} labelledBy={ids.labelId} onCommit={timeoutSec => update(index, { timeoutSec })} />}
            </ScriptField>
          </div>
          <Button size="sm" variant="ghost" onClick={() => remove(index)}>{t('ch.script.remove')}</Button>
        </fieldset>
      ))}
      <Button size="sm" onClick={add}>{t('ch.script.add')}</Button>
    </div>
  )
}

function ScriptField({ label, hint, children }) {
  const labelId = useId()
  const descId = useId()
  return (
    <div className="tda-script-field">
      <span id={labelId} className="tda-small tda-strong">{label}</span>
      {children({ labelId, descId: hint ? descId : undefined })}
      {hint ? <span id={descId} className="tda-small tda-muted">{hint}</span> : null}
    </div>
  )
}

function ChannelActions({ channel }) {
  const { t, err, actions, problems, frozen } = useAdmin()
  const [runState, runScripts] = useSaveState()
  const [openState, runOpen] = useSaveState()
  const [wakeState, runWake] = useSaveState()
  const [wakeNote, setWakeNote] = useState(null)
  const wakeHintId = useId()
  const [results, setResults] = useState(null)
  const builtin = channel.builtin === 'conversation'
  const hasScripts = (channel.scripts?.length ?? 0) > 0

  const runNow = () => runScripts(async () => {
    setResults(null)
    const res = await adminApi.runChannel(channel.id)
    setResults(Array.isArray(res?.results) ? res.results : [])
  })
  const open = () => runOpen(async () => {
    const res = await adminApi.openChannel(channel.id)
    const target = channelOpenTarget(res)
    if (!target) throw new Error(t('ch.openNoSession'))
    if (!(await actions.openSession(target))) throw new Error(t('ch.openFailed'))
  })
  const wake = () => runWake(async () => {
    setWakeNote(null)
    const res = await adminApi.wakeChannel(channel.id)
    if (res && res.started === false) {
      const key = notStartedKey('ch.wakeReason', res.reason, problems)
      const error = new Error(key ? knownText(t, key, String(res.reason)) : t('ch.wakeNotStarted'))
      error.notStarted = true
      throw error
    }
    setWakeNote(t('ch.wakeStarted'))
  })
  // REVISION-4: the channel is a registered conversation; /open makes sure it exists first, so the
  // button only needs the plugin not to be frozen.
  const sessionState = channel?.session?.state
  const scriptName = id => channel.scripts?.find(s => s.id === id)?.description || id
  const feedback = [runState, openState].find(s => s.phase === 'error')

  return (
    <div className="tda-editor-actions">
      <div className="tda-btn-row">
        {builtin ? null : (
          <Button size="sm" onClick={runNow} disabled={!hasScripts || runState.phase === 'saving'} title={hasScripts ? undefined : t('ch.runNoScripts')}>
            {runState.phase === 'saving' ? t('ch.running') : t('ch.run')}
          </Button>
        )}
        <Button size="sm" onClick={wake} disabled={wakeState.phase === 'saving' || !channel.enabled || frozen} aria-describedby={wakeHintId}>
          {wakeState.phase === 'saving' ? t('ch.waking') : t('ch.wake')}
        </Button>
        <Button size="sm" onClick={open} disabled={openState.phase === 'saving'}>
          {t('ch.open')}
        </Button>
      </div>
      <p id={wakeHintId} className="tda-muted tda-small">{frozen ? t('ch.wakeFrozen') : channel.enabled ? t('ch.wakeHint') : t('ch.wakeDisabled')}</p>
      {wakeState.phase === 'error'
        ? <p className="tda-inline-error tda-small" role="alert">{wakeState.error?.notStarted ? t('banner.runFailed', { message: wakeState.error.message }) : t('common.actionFailed', { message: err(wakeState.error) })}</p>
        : wakeNote ? <p className="tda-small tda-ok-text" role="status">{wakeNote}</p> : null}
      {sessionState && sessionState !== 'ok' ? <p className="tda-muted tda-small">{knownText(t, `ch.session.${sessionState}`, '')}</p> : null}
      {!builtin && !hasScripts ? <p className="tda-muted tda-small">{t('ch.runNoScripts')}</p> : null}
      {feedback ? <p className="tda-inline-error tda-small" role="alert">{t('common.actionFailed', { message: err(feedback.error) })}</p> : null}
      {results ? (
        <ul className="tda-run-results" aria-live="polite">
          {results.length === 0 ? <li className="tda-muted tda-small">{t('ch.runNoScripts')}</li> : null}
          {results.map(r => (
            <li key={r.scriptId} data-ok={r.ok ? 'true' : 'false'}>
              {r.ok
                ? tc(t, 'ch.runResult.ok', r.itemCount ?? 0, { script: scriptName(r.scriptId), ms: r.durationMs ?? 0 })
                : t('ch.runResult.err', { script: scriptName(r.scriptId), error: r.error || '?' })}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
