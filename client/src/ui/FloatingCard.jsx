// A fixed-position card rendered into the document body through DSH's document portal.
// The composer is a containing block for fixed descendants (ui-conversation README), so
// overlays from conversation.input.dock must leave it or they get clipped.

import { useCallback, useState } from 'react'
import { placeFloatingCard } from './position.js'
import { useIsoLayoutEffect } from './hooks.js'

const HIDDEN = { position: 'fixed', left: 0, top: 0, visibility: 'hidden' }

/**
 * Top edge of the composer card under this dock (ui-conversation marks it data-composer-card,
 * InputBar.tsx:465); falls back to the dock's own bottom edge. null when neither is found.
 */
function composerTop(anchor) {
  const dock = anchor?.closest?.('.tdx-dock')
  const seat = anchor?.closest?.('[data-composer-seat]')
  const card = seat?.querySelector?.('[data-composer-card]')
  if (card) return card.getBoundingClientRect().top
  return dock ? dock.getBoundingClientRect().bottom : null
}

/**
 * @param {object} props
 * @param {import('react').FC<{children?:any, onKeyDown?:(e:KeyboardEvent)=>void}>} props.Portal - from useDocumentPortal().
 * @param {{current: HTMLElement|null}} props.anchorRef
 * @param {{current: HTMLElement|null}} props.cardRef
 * @param {object} props.cardProps - spread onto the card element.
 * @param {() => void} props.onClose
 * @param {string} props.className
 * @param {{x:number, y:number}|null} [props.point] - mouse position when a hover opened the card:
 *   the card is placed beside it (fixed for this opening). Null: above / below the anchor.
 * @param {{current: Element|null}} [props.placeRef] - element to place against instead of the
 *   anchor (the whole vertical list: the card floats above the group, left-aligned with it).
 */
export function FloatingCard({ Portal, anchorRef, cardRef, cardProps, onClose, className, children, point = null, placeRef = null }) {
  const [style, setStyle] = useState(HIDDEN)

  const place = useCallback(() => {
    const anchor = anchorRef.current
    const card = cardRef.current
    if (!anchor || !card) return
    const rect = (placeRef?.current ?? anchor).getBoundingClientRect()
    const root = document.documentElement
    const pos = placeFloatingCard({
      point,
      floor: point ? composerTop(anchor) : null,
      anchor: rect,
      card: { width: card.offsetWidth, height: card.scrollHeight },
      viewport: { width: root.clientWidth, height: root.clientHeight },
    })
    setStyle(prev => (prev.left === pos.left && prev.top === pos.top && prev.maxHeight === pos.maxHeight
      ? prev
      : { position: 'fixed', left: pos.left, top: pos.top, maxHeight: pos.maxHeight }))
  }, [anchorRef, cardRef, placeRef, point?.x, point?.y])

  useIsoLayoutEffect(() => {
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    // The anchor can change size under an open card (a long press expands the chip; the row
    // re-lays out); the card's own size changes with its content. Re-place on either.
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => place()) : null
    if (anchorRef.current) observer?.observe(anchorRef.current)
    if (cardRef.current) observer?.observe(cardRef.current)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      observer?.disconnect()
    }
  }, [place, anchorRef, cardRef])

  // A pointer-placed card never covers the composer; the pointer entering the composer closes it.
  useIsoLayoutEffect(() => {
    if (!point) return undefined
    // Only a real move onto the composer card closes it (not a synthetic event after a layout
    // change, and not the dock area above the card).
    let last = null
    const onMove = (event) => {
      if (event.pointerType === 'touch') return
      const moved = !last || last.x !== event.clientX || last.y !== event.clientY
      last = { x: event.clientX, y: event.clientY }
      if (!moved || cardRef.current?.contains(event.target)) return
      if (event.target?.closest?.('[data-composer-card]')) onClose()
    }
    document.addEventListener('pointermove', onMove, true)
    return () => document.removeEventListener('pointermove', onMove, true)
  }, [point, anchorRef, cardRef, onClose])

  const onKeyDown = useCallback((event) => {
    if (event.key === 'Escape') onClose()
  }, [onClose])

  const body = (
    <div ref={cardRef} className={className} style={style} {...cardProps}>
      {children}
    </div>
  )
  // Portal is a DSH standard prop; without it (older hosts) render in place.
  return Portal ? <Portal onKeyDown={onKeyDown}>{body}</Portal> : body
}
