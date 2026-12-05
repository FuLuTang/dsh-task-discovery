// Integer input with range validation and a unit label; saves on blur / Enter.

import { NUMBER_FIELDS, parseNumberField } from '../validate.js'
import { TextField } from './TextField.jsx'

export function NumberField({ field, value, onCommit, t, disabled, labelledBy, describedBy }) {
  const spec = NUMBER_FIELDS[field]
  const parse = (text) => {
    const res = parseNumberField(field, text)
    if (res.ok) return res
    const message = res.error === 'range'
      ? t('validate.range', { min: res.min, max: res.max })
      : t(res.error === 'not-integer' ? 'validate.notInteger' : 'validate.notNumber')
    return { ok: false, message }
  }
  return (
    <span className="tda-number">
      <TextField
        value={value === undefined || value === null ? '' : String(value)}
        parse={parse}
        onCommit={onCommit}
        disabled={disabled}
        inputMode="numeric"
        labelledBy={labelledBy}
        describedBy={describedBy}
        width={88}
      />
      <span className="tda-unit" aria-hidden="true">{t(spec.unit)}</span>
    </span>
  )
}
