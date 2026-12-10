// Integer input with a unit label; saves on blur / Enter (the Host checks the range).

import { NUMBER_UNITS, parseNumberField } from '../validate.js'
import { TextField } from './TextField.jsx'

export function NumberField({ field, value, onCommit, t, disabled, labelledBy, describedBy }) {
  const parse = (text) => {
    const res = parseNumberField(text)
    if (res.ok) return res
    return { ok: false, message: t(res.error === 'not-integer' ? 'validate.notInteger' : 'validate.notNumber') }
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
      <span className="tda-unit" aria-hidden="true">{t(NUMBER_UNITS[field])}</span>
    </span>
  )
}
