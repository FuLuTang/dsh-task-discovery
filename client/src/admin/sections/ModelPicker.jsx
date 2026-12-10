// Model choice for one config key, from GET /models.

import { useAdmin } from '../context.js'
import { modelKey, sameModel } from '../validate.js'
import { Select } from '../controls/basic.jsx'

/**
 * @param {object} props
 * @param {{status:string, data:any, error:any, reload:()=>void}} props.models
 * @param {{provider:string, model:string}|null} props.value
 * @param {(value:{provider:string, model:string}|null) => void} props.onChange
 * @param {string} [props.noneLabel] - label of the "nothing selected" option.
 */
export function ModelPicker({ models, value, onChange, noneLabel, labelledBy, describedBy, disabled }) {
  const { t, err } = useAdmin()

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
