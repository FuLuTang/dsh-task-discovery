export const localeTag = localeId => localeId === 'zh' ? 'zh-CN' : localeId || 'en'

// Form dates and sample prompts follow the user's calendar day, not UTC.
export function localYmd(ms = Date.now()) {
  const date = new Date(ms)
  const pad = n => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
