// Integer input with a unit label; saves on blur / Enter (the Host checks the range).

import { NUMBER_UNITS, parseBudget, parseNumberField } from '../validate.js'
import { TextField } from './TextField.jsx'

export function NumberField({ field, value, onCommit, t, disabled, labelledBy, describedBy, commitEqual }) {
  const budget = field === 'budgetUnits'
  const parse = (text) => {
    const res = budget ? parseBudget(text) : parseNumberField(text)
    if (res.ok) return res
    return { ok: false, message: t(res.error === 'not-integer' ? 'validate.notInteger' : 'validate.notNumber') }
  }
  return (
    <span className="tda-number">
      <TextField
        value={value === undefined || value === null ? '' : String(budget ? value / 10_000 : value)}
        parse={parse}
        commitEqual={commitEqual}
        onCommit={onCommit}
        disabled={disabled}
        inputMode={budget ? 'decimal' : 'numeric'}
        labelledBy={labelledBy}
        describedBy={describedBy}
        width={88}
      />
      <span className="tda-unit" aria-hidden="true">{t(NUMBER_UNITS[field])}</span>
    </span>
  )
}
