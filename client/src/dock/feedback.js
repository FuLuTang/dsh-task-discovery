import { apiRequest } from '../api/http.js'

import { DOWN_REASONS as reasons } from '../../../host/core/feedback-fields.js'
export { reasons }

// Only keyboard choices resume at the dismissed suggestion's slot, or the composer if it is empty.
export function focusAfterReason(detail, dock, index, focusComposer) {
  if (detail !== 0) return
  const next = dock?.querySelectorAll('[role="listitem"] .tdx-item-hit:not([tabindex="-1"]):not([inert] *)')[index]
  if (next) next.focus({ preventScroll: true })
  else focusComposer()
}

export async function sendReason({ sample, id, accepted }, reason, request = apiRequest) {
  if (sample || !reasons.includes(reason)) return
  try {
    if (await accepted) await request('POST', `items/${encodeURIComponent(id)}/reason`, { body: { reason } })
  } catch { /* Optional feedback never blocks dismissal. */ }
}
