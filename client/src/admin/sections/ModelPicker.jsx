// Model choice for one config key, from GET /models.

import { useAdmin } from '../context.js'
import { modelChoice, modelPairKey, sameModel } from '../validate.js'
import { effortOptions } from '../../i18n/effort.js'
import { Select } from '../controls/basic.jsx'

/**
 * @param {object} props
 * @param {{status:string, data:any, error:any, reload:()=>void}} props.models
 * @param {{provider:string, model:string, reasoningEffort?:string}|null} props.value
 * @param {(value:{provider:string, model:string, reasoningEffort?:string}|null) => void} props.onChange
 * @param {string} [props.noneLabel] - label of the "nothing selected" option.
 */
export function ModelPicker({ models, value, onChange, noneLabel, labelledBy, describedBy, disabled }) {
  const { t, err, compatible } = useAdmin()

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
  for (const m of list) options.push({ value: modelPairKey(m), label: m.label || `${m.provider} / ${m.model}` })
  const current = list.find(m => sameModel(m, value))
  if (value && !current) {
    options.push({ value: modelPairKey(value), label: t('settings.model.missing', { model: `${value.provider} / ${value.model}` }) })
  }
  const picker = <Select className="tda-select-wide" value={modelPairKey(value)} options={options}
    disabled={disabled} labelledBy={labelledBy} describedBy={describedBy}
    onChange={key => onChange(modelChoice(list.find(m => modelPairKey(m) === key), value?.reasoningEffort, compatible))} />
  if (!compatible || !value) return picker
  const levels = effortOptions(t, current?.reasoningEfforts, value.reasoningEffort)
  if (!levels.length) return picker
  return <span className="tda-model-pair">
    {picker}
    <label className="tda-effort">{t('effort.label')}
      <Select disabled={disabled} value={value.reasoningEffort ?? ''} options={levels}
        onChange={id => onChange(modelChoice(current ?? value, id, compatible))} />
    </label>
  </span>
}
