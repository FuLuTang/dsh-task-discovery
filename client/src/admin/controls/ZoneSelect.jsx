import { useMemo } from 'react'
import { useAdmin } from '../context.js'
import { zoneLabel } from '../format.js'
import { Select } from './basic.jsx'

export function ZoneSelect({ zone, ...props }) {
  const { localeId } = useAdmin()
  const options = useMemo(() => [...new Set([zone, 'UTC', ...(Intl.supportedValuesOf?.('timeZone') ?? [])])]
    .map(value => ({ value, label: zoneLabel(value, localeId) })), [zone, localeId])
  return <Select value={zone} options={options} {...props} />
}
