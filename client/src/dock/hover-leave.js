// After the pointer leaves a row of suggestions while a detail card is open, the row keeps its
// hover layout (expanded chip, card where it is) until the pointer is on neither the row nor the
// card and the card has closed. The card's own grace and safe-triangle decide when it closes, so
// crossing the gap between row and card never collapses anything. Pure enough for node:test:
// the document is passed in.

/** The open detail card (not a link / × tip), or null. */
export function openDetailCard(doc = globalThis.document) {
  return doc?.querySelector?.('.tdx-card:not(.tdx-tip)') ?? null
}

/**
 * Watch until the hover is really over, then call onGone once.
 * @param {{row: Element|null, card: () => Element|null, onGone: () => void, doc?: Document,
 *   pollMs?: number, setTimer?: Function, clearTimer?: Function}} opts
 * @returns {{stop: () => void}}
 */
export function hoverLeaveWatch({ row, card, onGone, doc = globalThis.document, pollMs = 120, setTimer = setInterval, clearTimer = clearInterval }) {
  let done = false
  let overRow = false
  const check = () => {
    if (done || overRow) return
    if (!card()) finish()
  }
  const onMove = (event) => {
    overRow = !!row?.contains(event.target)
    check()
  }
  // The card may close while the pointer rests in the gap: no move event then, so poll.
  const timer = setTimer(check, pollMs)
  doc?.addEventListener?.('pointermove', onMove, true)
  function stop() {
    if (done) return
    done = true
    clearTimer(timer)
    doc?.removeEventListener?.('pointermove', onMove, true)
  }
  function finish() {
    stop()
    onGone()
  }
  return { stop }
}
