const skipReasons = ['daily-limit', 'too-small', 'below-ratio', 'no-range', 'not-live', 'busy', 'no-activity', 'recently-active', 'nothing-new']

// Host errors are free text, not localized copy. Never surface the raw message.
export function compactionResult(record, localeId, t) {
  if (!Number.isFinite(record?.at) || !['auto', 'manual', 'host'].includes(record.source)) return null
  const { status, beforeTokens, afterTokens, reason, error } = record
  if (status === 'success') {
    if (![beforeTokens, afterTokens].every(n => Number.isFinite(n) && n >= 0)) return t('compact.success')
    const scale = localeId === 'zh' || localeId === 'ja' ? 10000 : 1000
    const numbers = new Intl.NumberFormat(localeId, { maximumFractionDigits: 1 })
    const size = n => n < scale ? numbers.format(n) : t('compact.size', { n: numbers.format(n / scale) })
    return t('compact.change', { before: size(beforeTokens), after: size(afterTokens) })
  }
  if (status !== 'failed' && status !== 'skipped') return null
  let key = skipReasons.includes(reason) ? reason : 'unknown'
  if (status === 'failed' && key === 'unknown') {
    if (/timeout|timed out|超时/i.test(error)) key = 'timeout'
    else if (/no compaction service/i.test(error)) key = 'unavailable'
  }
  return t(`compact.${status}`, { reason: t(`compact.${key}`) })
}
