// Command allowlist: what the main conversation and the channel conversations may run (GET /cli-rules).
// Grouped by source, what the main conversation added first and marked, so the user can check
// it afterwards; every rule can be deleted; the user can add one (regex + reason).

import { useId, useState } from 'react'
import { adminApi } from '../api.js'
import { useAdmin } from '../context.js'
import { useResource, useSaveState } from '../hooks.js'
import { Button, SaveState, Tag } from '../controls/basic.jsx'
import { AsyncBlock, Section } from '../controls/layout.jsx'
import { formatDateTime, tc } from '../format.js'
import { LONG_PATTERN, checkCliDraft, cliCounts, cliErrorKey, filterCliGroups, groupCliRules } from '../cli-rules.js'

const FILTERS = ['all', 'agent', 'user', 'builtin']
const TONE = { agent: 'info', user: 'neutral', builtin: 'neutral' }

export function CliRules({ defaultOpen }) {
  const { t } = useAdmin()
  return (
    <Section title={t('cli.title')} description={t('cli.desc')} defaultOpen={defaultOpen}>
      <CliRuleList />
    </Section>
  )
}

function CliRuleList() {
  const { t, err, rev } = useAdmin()
  const resource = useResource(adminApi.cliRules, { rev })
  const [filter, setFilter] = useState('all')
  return (
    <>
      <AsyncBlock resource={resource} t={t} errorText={err} isEmpty={data => !data?.rules?.length} empty={t('cli.empty')}>
        {(data) => {
          const groups = groupCliRules(data.rules)
          const counts = cliCounts(data.rules)
          const shown = filterCliGroups(groups, filter)
          return (
            <>
              <div className="tda-cli-filter" role="group" aria-label={t('cli.filterLabel')}>
                {FILTERS.map(f => (
                  <button
                    key={f}
                    type="button"
                    className="tda-chip-btn"
                    aria-pressed={filter === f}
                    disabled={f !== 'all' && counts[f] === 0}
                    onClick={() => setFilter(f)}
                  >
                    {t(`cli.filter.${f}`)}
                    <span className="tda-chip-count">{counts[f]}</span>
                  </button>
                ))}
              </div>
              {shown.length === 0 ? <p className="tda-state">{t('cli.emptyFilter')}</p> : shown.map(group => (
                <div key={group.source} className="tda-cli-group" data-source={group.source}>
                  <h4 className="tda-cli-group-title">
                    {t(`cli.group.${group.source}`)}
                    <span className="tda-muted"> · {tc(t, 'cli.count', group.rules.length)}</span>
                  </h4>
                  {group.source === 'agent' ? <p className="tda-cli-group-note">{t('cli.agentNote')}</p> : null}
                  <ul className="tda-cli-list">
                    {group.rules.map(rule => <CliRuleRow key={rule.id} rule={rule} resource={resource} />)}
                  </ul>
                </div>
              ))}
            </>
          )
        }}
      </AsyncBlock>
      {resource.status === 'error' && resource.data === null ? null : <AddCliRule resource={resource} />}
    </>
  )
}

function CliRuleRow({ rule, resource }) {
  const { t, err, confirm, localeId } = useAdmin()
  const [save, run] = useSaveState()
  const [expanded, setExpanded] = useState(false)
  const long = rule.pattern.length > LONG_PATTERN
  const source = ['agent', 'user', 'builtin'].includes(rule.source) ? rule.source : 'user'

  const remove = async () => {
    const ok = await confirm({
      title: t('cli.deleteConfirm.title'),
      body: t(source === 'builtin' ? 'cli.deleteConfirm.builtin' : 'cli.deleteConfirm.body'),
      confirm: t('common.delete'),
      cancel: t('common.cancel'),
      danger: true,
    })
    if (!ok) return
    await run(async () => {
      await adminApi.deleteCliRule(rule.id)
      resource.setData(d => ({ ...d, rules: d.rules.filter(r => r.id !== rule.id) }))
    })
  }

  return (
    <li className="tda-cli-rule" data-source={source}>
      <div className="tda-cli-rule-main">
        <code className="tda-cli-pattern" data-folded={long && !expanded ? 'true' : undefined} title={long && !expanded ? rule.pattern : undefined}>
          {rule.pattern}
        </code>
        <div className="tda-cli-meta">
          <Tag tone={TONE[source]}>{t(`cli.source.${source}`)}</Tag>
          {Number.isFinite(rule.addedAt) ? <span>{t('cli.addedAt', { time: formatDateTime(rule.addedAt, localeId) })}</span> : null}
          {long ? (
            <button type="button" className="tda-link" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>
              {t(expanded ? 'cli.collapse' : 'cli.expand')}
            </button>
          ) : null}
        </div>
        {rule.reason ? <p className="tda-cli-reason">{rule.reason}</p> : null}
      </div>
      <div className="tda-cli-actions">
        <Button size="sm" variant="ghost" onClick={remove} disabled={save.phase === 'saving'} aria-label={t('cli.deleteLabel', { pattern: rule.pattern.slice(0, 60) })}>
          {t('common.delete')}
        </Button>
        <SaveState state={save} t={t} errorText={err} />
      </div>
    </li>
  )
}

function AddCliRule({ resource }) {
  const { t, err } = useAdmin()
  const [open, setOpen] = useState(false)
  const [pattern, setPattern] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState(null)
  const [save, run] = useSaveState()
  const patternId = useId()
  const reasonId = useId()
  const errorId = useId()

  const submit = async (event) => {
    event.preventDefault()
    const local = checkCliDraft({ pattern, reason })
    if (local) { setError({ key: local, detail: '' }); return }
    setError(null)
    await run(async () => {
      try {
        const res = await adminApi.addCliRule({ pattern: pattern.trim(), reason: reason.trim() })
        if (res?.rule) {
          resource.setData(d => (d?.rules?.some(r => r.id === res.rule.id) ? d : { ...d, rules: [...(d?.rules ?? []), res.rule] }))
        }
        setError(res?.added === false ? { key: 'cli.exists', detail: '' } : null)
        if (res?.added !== false) { setPattern(''); setReason('') }
      } catch (e) {
        const mapped = cliErrorKey(e)
        setError(mapped.key ? mapped : { key: null, detail: err(e) })
        throw e
      }
    })
  }

  if (!open) {
    return (
      <div className="tda-after-list">
        <Button size="sm" onClick={() => setOpen(true)}>{t('cli.add')}</Button>
      </div>
    )
  }
  const describedBy = error ? errorId : undefined
  return (
    <form className="tda-cli-form" onSubmit={submit} noValidate>
      <label htmlFor={patternId} className="tda-row-label">{t('cli.field.pattern')}</label>
      <span className="tda-row-desc">{t('cli.field.patternHint')}</span>
      <input
        id={patternId}
        className="tda-input tda-mono"
        value={pattern}
        autoFocus
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        placeholder={t('cli.field.patternPlaceholder')}
        aria-invalid={error && error.key !== 'cli.err.reasonEmpty' && error.key !== 'cli.exists' ? true : undefined}
        aria-describedby={describedBy}
        onChange={e => setPattern(e.target.value)}
      />
      <label htmlFor={reasonId} className="tda-row-label">{t('cli.field.reason')}</label>
      <span className="tda-row-desc">{t('cli.field.reasonHint')}</span>
      <input
        id={reasonId}
        className="tda-input"
        value={reason}
        placeholder={t('cli.field.reasonPlaceholder')}
        aria-invalid={error?.key === 'cli.err.reasonEmpty' ? true : undefined}
        aria-describedby={describedBy}
        onChange={e => setReason(e.target.value)}
      />
      {error ? (
        <p id={errorId} className={error.key === 'cli.exists' ? 'tda-muted' : 'tda-inline-error'} role="alert">
          {error.key ? t(error.key) : t('cli.err.host', { message: error.detail })}
          {error.key && error.detail ? <span className="tda-cli-detail">{error.detail}</span> : null}
        </p>
      ) : null}
      <div className="tda-inline-gap">
        <Button size="sm" variant="primary" type="submit" disabled={save.phase === 'saving'}>{t('cli.addSubmit')}</Button>
        <Button size="sm" variant="ghost" type="button" onClick={() => { setOpen(false); setError(null) }}>{t('common.cancel')}</Button>
        {save.phase === 'saving' ? <span className="tda-save" role="status">{t('common.saving')}</span> : null}
      </div>
    </form>
  )
}
