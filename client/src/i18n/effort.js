export function effortLabel(t, id) {
  const key = `effort.level.${id}`
  const label = t(key)
  return label === key ? id : label
}

export function effortOptions(t, available, saved) {
  const ids = Array.isArray(available) ? available : []
  if (!ids.length && !saved) return []
  const options = [{ value: '', label: t('effort.default') }]
  for (const id of ids) options.push({ value: id, label: effortLabel(t, id) })
  if (saved && !ids.includes(saved)) {
    options.push({ value: saved, label: t('effort.missing', { effort: effortLabel(t, saved) }), disabled: true })
  }
  return options
}
