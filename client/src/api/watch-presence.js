import { apiRequest } from './http.js'

// Page load and return to foreground only. Even failed attempts count for the hour.
export function watchPresence() {
  let last = -Infinity
  const report = () => {
    const now = Math.floor(Date.now() / 3_600_000)
    if (now === last) return
    last = now
    void apiRequest('POST', 'presence').catch(() => {})
  }
  const onVisibility = () => {
    if (document.visibilityState === 'visible') report()
  }
  report()
  document.addEventListener('visibilitychange', onVisibility)
  return () => document.removeEventListener('visibilitychange', onVisibility)
}
