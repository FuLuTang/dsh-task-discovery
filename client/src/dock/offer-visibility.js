import { reportOfferShown } from '../api/feed-store.js'

export function watchOfferShown(node, id, measuring, leaving) {
  if (measuring || leaving || !id || !node) return
  const doc = node.ownerDocument
  const Observer = doc.defaultView?.IntersectionObserver
  if (!Observer) return
  let visible = false
  const check = () => {
    if (!visible || doc.hidden || !node.isConnected || node.closest('[inert]')) return
    reportOfferShown(id)
    stop()
  }
  const observer = new Observer(([entry]) => {
    visible = entry.intersectionRatio > 0
    check()
  }, { threshold: 0.01 })
  const stop = () => {
    observer.disconnect()
    observer.takeRecords()
    doc.removeEventListener('visibilitychange', check)
  }
  observer.observe(node)
  doc.addEventListener('visibilitychange', check)
  return stop
}
