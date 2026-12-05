// Model choice for one config key. Uses GET /models; when the Host answers 501 the picker
// degrades to two free-text inputs (provider + model id) with an explicit save.

import { useEffect, useState } from 'react'
import { useAdmin } from '../context.js'
import { modelKey, parseModelRef, sameModel } from '../validate.js'
import { Button, Select } from '../controls/basic.jsx'

/**
 * @param {object} props
 * @param {{status:string, data:any, error:any, reload:()=>void}} props.models
 * @param {{provider:string, model:string}|null} props.value
 * @param {(value:{provider:string, model:string}|null) => void} props.onChange
 * @param {string} [props.noneLabel] - label of the "nothing selected" option.
 */
export function ModelPicker({ models, value, onChange, noneLabel, labelledBy, describedBy, disabled }) {
  const { t, err } = useAdmin()

  if (models.status === 'error' && models.error?.status === 501) {
    return <ManualModel value={value} onChange={onChange} labelledBy={labelledBy} disabled={disabled} />
  }
  if (models.status === 'error' && !models.data) {
    return (
      <span className="tda-inline-error tda-inline-gap" role="alert">
        {t('common.loadFailed', { message: err(models.error) })}
        <button type="button" className="tda-link" onClick={models.reload}>{t('common.retry')}</button>
      </span>
    )
  }
  if (!models.data) return <span className="tda-muted">{t('common.loading')}</span>

  const list = Array.isArray(models.data.models) ? models.data.models : []
  const options = [{ value: '', label: noneLabel ?? t('settings.model.none') }]
  for (const m of list) options.push({ value: modelKey(m), label: m.label || `${m.provider} / ${m.model}` })
  if (value && !list.some(m => sameModel(m, value))) {
    options.push({ value: modelKey(value), label: t('settings.model.missing', { model: `${value.provider} / ${value.model}` }) })
  }
  return (
    <Select
      className="tda-select-wide"
      value={modelKey(value)}
      options={options}
      disabled={disabled}
      labelledBy={labelledBy}
      describedBy={describedBy}
      onChange={(key) => {
        if (key === '') onChange(null)
        else {
          const [provider, model] = key.split('\u0000')
          onChange({ provider, model })
        }
      }}
    />
  )
}

function ManualModel({ value, onChange, labelledBy, disabled }) {
  const { t } = useAdmin()
  const [provider, setProvider] = useState(value?.provider ?? '')
  const [model, setModel] = useState(value?.model ?? '')
  const [error, setError] = useState(null)
  const [focused, setFocused] = useState(false)
  const dirty = provider !== (value?.provider ?? '') || model !== (value?.model ?? '')
  // The model can change elsewhere (switched inside a conversation and written back): follow it,
  // unless the user is typing here.
  useEffect(() => {
    if (focused) return
    setProvider(value?.provider ?? '')
    setModel(value?.model ?? '')
  }, [value?.provider, value?.model, focused])
  const save = () => {
    const res = parseModelRef(provider, model)
    if (!res.ok) {
      setError(t('settings.model.bothRequired'))
      return
    }
    setError(null)
    onChange(res.value)
  }
  return (
    <span
      className="tda-manual-model"
      role="group"
      aria-labelledby={labelledBy}
      onFocus={() => setFocused(true)}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false) }}
    >
      <span className="tda-muted tda-small">{t('settings.model.manual')}</span>
      <input
        className="tda-input"
        value={provider}
        disabled={disabled}
        placeholder={t('settings.model.provider')}
        aria-label={t('settings.model.provider')}
        onChange={e => setProvider(e.target.value)}
      />
      <input
        className="tda-input"
        value={model}
        disabled={disabled}
        placeholder={t('settings.model.model')}
        aria-label={t('settings.model.model')}
        onChange={e => setModel(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') save() }}
      />
      <Button size="sm" variant="primary" disabled={disabled || !dirty} onClick={save}>{t('common.save')}</Button>
      {error ? <span className="tda-field-error">{error}</span> : null}
    </span>
  )
}
