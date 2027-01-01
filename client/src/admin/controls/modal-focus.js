// Re-read on Tab: fields can be added, disabled or hidden while editing.
export function tabStops(root) {
  return [...root.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]')]
    .filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert]')
      && el.getClientRects().length && root.ownerDocument.defaultView.getComputedStyle(el).visibility === 'visible')
}

export function modalKeyDown(event, dismiss) {
  if (event.defaultPrevented || event.nativeEvent?.isComposing) return
  if (event.key === 'Escape') {
    // React events bubble through portals. One Escape belongs to one layer.
    event.preventDefault()
    event.stopPropagation()
    dismiss()
  } else if (event.key === 'Tab') {
    const root = event.currentTarget
    const stops = tabStops(root)
    const active = root.ownerDocument.activeElement
    const first = stops[0] ?? root
    const last = stops.at(-1) ?? root
    if (!stops.includes(active) || active === (event.shiftKey ? first : last)) {
      event.preventDefault()
      const target = event.shiftKey ? last : first
      target.focus()
    }
  }
}

export function restoreModalFocus(root, returnFocus) {
  // Wait for card refs to settle. Ignore Strict Mode's simulated unmount and
  // never steal focus from a new dialog or a replacement for a deleted card.
  const doc = root.ownerDocument
  if (root.isConnected || (doc.activeElement && doc.activeElement !== doc.body)) return
  const target = returnFocus?.()
  if (target?.isConnected) target.focus()
}
