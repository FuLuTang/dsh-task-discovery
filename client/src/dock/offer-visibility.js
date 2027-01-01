import { reportOfferShown } from '../api/feed-store.js'
import { observeExposure } from './exposure.js'

export function watchOfferShown(node, id, measuring, leaving) {
  if (measuring || leaving || !id || !node) return
  return observeExposure(node, 0, (visible, entry, stop) => {
    if (!visible) return
    reportOfferShown(id)
    stop()
  })
}
