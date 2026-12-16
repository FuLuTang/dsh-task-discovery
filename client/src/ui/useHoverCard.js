// Hover / long-press disclosure for a floating detail card.
//
// Hover-capable pointers: open after CARD_OPEN_DELAY_MS, close after a short grace so the
// pointer can travel into the card (its link stays clickable).
// Touch: a long press opens the card; the click that ends the press is swallowed.
// Keyboard: focus-visible opens it after the same delay; Escape and blur close it.

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { CARD_CLOSE_GRACE_MS, CARD_OPEN_DELAY_MS, LONG_PRESS_MS, LONG_PRESS_SLOP_PX } from '../constants.js'
import { useLatest } from './hooks.js'
import { bridgeTriangle, inSafeTriangle, pointerStillOver } from './position.js'

/** Longest the safe-triangle bridge keeps a card alive after the pointer left its item. */
const BRIDGE_MAX_MS = 800
import { createLongPress } from './long-press.js'

function focusVisible(el) {
  try { return el.matches(':focus-visible') } catch { return true }
}

const TABBABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Tabbable descendants of a root (document order, skipping tabindex=-1 and hidden ones). */
export function tabbables(root) {
  if (!root) return []
  return [...root.querySelectorAll(TABBABLE)].filter(el => el.tabIndex >= 0 && el.getClientRects().length > 0)
}

/** Focus the first tabbable element after `anchor` in the page, skipping `skip`. */
function focusAfter(anchor, skip) {
  const all = tabbables(document.body).filter(el => !skip?.contains(el))
  const own = tabbables(anchor)
  const last = own[own.length - 1] ?? anchor
  const index = all.indexOf(last)
  const next = index >= 0 ? all[index + 1] : null
  next?.focus()
}

/**
 * @param {{hoverCapable: boolean, disabled?: boolean, onLongPress?: () => void, openDelayMs?: number}} options
 *   onLongPress fires with the card when a touch long press opens it.
 */
export function useHoverCard({ hoverCapable, disabled = false, onLongPress, openDelayMs = CARD_OPEN_DELAY_MS }) {
  const [open, setOpen] = useState(false)
  // Where the mouse was when a hover opened the card (viewport coordinates); null when focus or a
  // long press opened it. Fixed at opening: the card does not follow the pointer afterwards.
  const [openPoint, setOpenPoint] = useState(null)
  const mousePoint = useRef(null)
  const id = useId()
  const anchorRef = useRef(null)
  const cardRef = useRef(null)
  const openTimer = useRef(null)
  const closeTimer = useRef(null)
  const hoverRef = useLatest(hoverCapable)
  const longPressRef = useLatest(onLongPress)
  const longPress = useRef(null)
  if (longPress.current === null) {
    longPress.current = createLongPress({
      delayMs: LONG_PRESS_MS,
      slopPx: LONG_PRESS_SLOP_PX,
      onLongPress: () => {
        setOpenPoint(null)
        setOpen(true)
        longPressRef.current?.()
      },
    })
  }

  const clear = (timer) => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
  }
  const cancelOpen = useCallback(() => clear(openTimer), [])
  const cancelClose = useCallback(() => clear(closeTimer), [])
  const close = useCallback(() => {
    clear(openTimer)
    clear(closeTimer)
    stopBridge()
    setOpen(false)
  }, [])
  // While an interactive part of the item (link, ×) shows its own tip, the card stays shut.
  const suppressed = useRef(false)
  const hovering = useRef(false)
  const scheduleOpen = useCallback((byPointer = false) => {
    clear(closeTimer)
    if (suppressed.current || openTimer.current !== null) return
    openTimer.current = setTimeout(() => {
      openTimer.current = null
      setOpenPoint(byPointer && mousePoint.current ? { ...mousePoint.current } : null)
      setOpen(true)
    }, openDelayMs)
  }, [openDelayMs])
  // Where the mouse really is. Layout changes under a still mouse (a live update re-rendering the
  // list, a width lock, the card being placed) can make the browser report a leave without any
  // movement; a close is confirmed against this point first (pointerStillOver).
  const lastMouse = useRef(null)
  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined
    const onMove = (event) => {
      if (event.pointerType === 'touch') return
      lastMouse.current = { x: event.clientX, y: event.clientY }
      // A leave the browser never reported (the element under the pointer was removed): once the
      // mouse really is elsewhere, start the normal grace + bridge.
      if (closeTimer.current === null && !bridge.current
        && !pointerStillOver(lastMouse.current, anchorRef.current, cardRef.current)) {
        armClose()
        startBridge(event)
      }
    }
    document.addEventListener('pointermove', onMove, true)
    return () => document.removeEventListener('pointermove', onMove, true)
  }, [open])
  const confirmClose = () => {
    closeTimer.current = null
    if (pointerStillOver(lastMouse.current, anchorRef.current, cardRef.current)) return
    stopBridge()
    setOpen(false)
  }

  const armClose = useCallback(() => {
    clear(openTimer)
    if (closeTimer.current !== null) return
    closeTimer.current = setTimeout(confirmClose, CARD_CLOSE_GRACE_MS)
  }, [])

  // Hover bridge (safe triangle): after the pointer leaves the item while the card is open, moves
  // inside the triangle from the leave point to the card's near edge keep re-arming the close
  // grace, so a slow diagonal path towards the card does not lose it. Moves elsewhere (e.g. to the
  // row's ×, or another row) let the normal 150ms grace run out. Capped at BRIDGE_MAX_MS.
  const bridge = useRef(null)
  function stopBridge() {
    if (!bridge.current) return
    document.removeEventListener('pointermove', bridge.current.onMove, true)
    bridge.current = null
  }
  const startBridge = useCallback((event) => {
    stopBridge()
    const card = cardRef.current
    const anchor = anchorRef.current
    if (!card || !anchor || typeof document === 'undefined') return
    const apex = { x: event.clientX, y: event.clientY }
    const startedAt = Date.now()
    const onMove = (move) => {
      if (Date.now() - startedAt > BRIDGE_MAX_MS) { stopBridge(); return }
      const [, a, b] = bridgeTriangle(apex, card.getBoundingClientRect(), anchor.getBoundingClientRect())
      if (inSafeTriangle({ x: move.clientX, y: move.clientY }, apex, a, b)) {
        clear(closeTimer)
        closeTimer.current = setTimeout(confirmClose, CARD_CLOSE_GRACE_MS)
      }
    }
    bridge.current = { onMove }
    document.addEventListener('pointermove', onMove, true)
  }, [])

  useEffect(() => () => {
    clear(openTimer)
    clear(closeTimer)
    stopBridge()
    longPress.current?.dispose()
  }, [])

  useEffect(() => { if (disabled) close() }, [disabled, close])

  // Leaving the window (switching apps or tabs) closes it: no card left behind (0.3 review).
  useEffect(() => {
    if (!open || typeof window === 'undefined') return undefined
    window.addEventListener('blur', close)
    return () => window.removeEventListener('blur', close)
  }, [open, close])

  // Any press outside the anchor and the card dismisses an open card.
  useEffect(() => {
    if (!open) return undefined
    const onDown = (event) => {
      const target = event.target
      if (anchorRef.current?.contains(target) || cardRef.current?.contains(target)) return
      close()
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [open, close])

  /**
   * on: close the card and keep it shut (the pointer or focus is on a link / ×, which shows its
   * own tip). off: the pointer or keyboard focus is back on the rest of the item: open as usual.
   */
  const suppress = useCallback((on) => {
    if (suppressed.current === on) return
    suppressed.current = on
    if (on) { close(); return }
    const active = typeof document === 'undefined' ? null : document.activeElement
    if (hovering.current) scheduleOpen(true)
    else if (active && anchorRef.current?.contains(active) && focusVisible(active)) scheduleOpen()
  }, [close, scheduleOpen])

  const anchorProps = {
    onPointerEnter(event) {
      if (event.pointerType !== 'touch') hovering.current = true
      if (disabled || event.pointerType === 'touch' || !hoverRef.current) return
      mousePoint.current = { x: event.clientX, y: event.clientY }
      lastMouse.current = { x: event.clientX, y: event.clientY }
      stopBridge()
      scheduleOpen(true)
    },
    onPointerLeave(event) {
      if (event.pointerType === 'touch') return
      hovering.current = false
      if (open) {
        armClose()
        startBridge(event)
      } else cancelOpen()
    },
    onFocus(event) {
      if (!disabled && focusVisible(event.target)) scheduleOpen()
    },
    onBlur(event) {
      const next = event.relatedTarget
      if (next && (anchorRef.current?.contains(next) || cardRef.current?.contains(next))) return
      close()
    },
    onKeyDown(event) {
      // Keys inside the portaled card bubble here through the React tree; the card handles them.
      if (cardRef.current?.contains(event.target)) return
      if (event.key === 'Escape' && (open || openTimer.current !== null)) {
        event.preventDefault()
        event.stopPropagation()
        close()
        return
      }
      // Tab from the item's last control continues into the open card (it lives at the end of <body>).
      if (event.key === 'Tab' && !event.shiftKey && open) {
        const own = tabbables(anchorRef.current)
        const inCard = tabbables(cardRef.current)
        if (inCard.length > 0 && event.target === own[own.length - 1]) {
          event.preventDefault()
          inCard[0].focus()
        }
      }
    },
    onPointerDown(event) {
      if (disabled || event.pointerType !== 'touch') return
      // Presses inside the portaled card bubble here through the React tree; they are not long presses.
      if (cardRef.current?.contains(event.target)) return
      longPress.current.down(event.clientX, event.clientY)
    },
    onPointerMove(event) {
      if (event.pointerType !== 'touch') {
        mousePoint.current = { x: event.clientX, y: event.clientY }
        lastMouse.current = { x: event.clientX, y: event.clientY }
      }
      longPress.current.move(event.clientX, event.clientY)
    },
    onPointerUp() {
      longPress.current.up()
    },
    onPointerCancel() {
      longPress.current.up()
    },
    onContextMenu(event) {
      // During a touch press this completes the long press at once (Android may send it before
      // our timer); either way the native menu / callout is suppressed.
      if (longPress.current.contextMenu()) event.preventDefault()
    },
  }

  const cardProps = {
    id,
    onKeyDown(event) {
      event.stopPropagation()
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
        tabbables(anchorRef.current)[0]?.focus()
        return
      }
      if (event.key !== 'Tab') return
      const inCard = tabbables(cardRef.current)
      const own = tabbables(anchorRef.current)
      if (event.shiftKey && event.target === inCard[0]) {
        event.preventDefault()
        own[own.length - 1]?.focus()
      } else if (!event.shiftKey && event.target === inCard[inCard.length - 1]) {
        event.preventDefault()
        const anchor = anchorRef.current
        const card = cardRef.current
        close()
        focusAfter(anchor, card)
      }
    },
    onBlur(event) {
      const next = event.relatedTarget
      if (next && (anchorRef.current?.contains(next) || cardRef.current?.contains(next))) return
      close()
    },
    onPointerEnter(event) {
      if (event.pointerType === 'touch') return
      cancelClose()
      stopBridge()
    },
    onPointerLeave(event) {
      if (event.pointerType !== 'touch') armClose()
    },
  }

  /** Call at the start of a click handler: true means this click ended a long press and must be ignored. */
  const consumeLongPress = useCallback(() => {
    const swallow = longPress.current.consumeClick()
    return swallow
  }, [])

  /** Put on the element that should announce the card (the item's main button). */
  const describedBy = open ? id : undefined

  return { open, openPoint, close, suppress, anchorRef, cardRef, anchorProps, cardProps, consumeLongPress, describedBy }
}
