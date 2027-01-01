import { apiRequest } from './http.js'

// Page load and return to foreground only. Even failed attempts count for the hour.
export function watchPresence(locale) {
  let last = -Infinity, lastLocale
  const report = () => {
    const now = Math.floor(Date.now() / 3_600_000)
    const uiLocale = locale.getSnapshot().active
    if (now === last && uiLocale === lastLocale) return
    last = now
    lastLocale = uiLocale
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
    void apiRequest('POST', 'presence', { body: { timeZone, uiLocale } }).catch(() => {})
  }
  const onVisibility = () => {
    if (document.visibilityState === 'visible') report()
  }
  onVisibility()
  document.addEventListener('visibilitychange', onVisibility)
  return () => document.removeEventListener('visibilitychange', onVisibility)
}
