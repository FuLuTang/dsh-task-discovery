export const available = node => node?.isConnected && !node.closest('[inert]') && !node.ownerDocument.hidden

// Observe in the node's window. Callers decide whether focus or dwell time matters.
export function observeExposure(node, threshold, callback) {
  const doc = node?.ownerDocument
  const Observer = doc?.defaultView?.IntersectionObserver
  if (typeof Observer !== 'function') return
  let entry, stopped = false
  const check = () => {
    if (!stopped && entry) callback(entry.intersectionRatio > 0 && entry.intersectionRatio >= threshold && available(node), entry, stop)
  }
  const observer = new Observer(entries => {
    for (entry of entries) check()
  // An edge touching at ratio zero can already be intersecting. Request the
  // next positive crossing too, so it isn't lost when the card scrolls in.
  }, { threshold: threshold || Number.EPSILON })
  function stop() {
    if (stopped) return
    stopped = true
    observer.disconnect()
    observer.takeRecords?.()
    doc.removeEventListener('visibilitychange', check)
  }
  doc.addEventListener('visibilitychange', check)
  observer.observe(node)
  return stop
}
