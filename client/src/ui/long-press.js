// Touch long press, as a small controller (used by useHoverCard; pure enough for node:test with
// injected timers). A press that stays within LONG_PRESS_SLOP_PX for LONG_PRESS_MS fires
// onLongPress; the click the browser may synthesize on release is then swallowed (no fill).

/**
 * @param {{delayMs:number, slopPx:number, onLongPress:()=>void,
 *   setTimer?:(fn:()=>void, ms:number)=>any, clearTimer?:(id:any)=>void}} options
 */
export function createLongPress({ delayMs, slopPx, onLongPress, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let press = null
  let swallow = false
  const cancel = () => {
    if (press) clearTimer(press.timer)
    press = null
  }
  const complete = () => {
    if (press) clearTimer(press.timer)
    press = null
    swallow = true
    onLongPress()
  }
  return {
    /** pointerdown with pointerType 'touch'. */
    down(x, y) {
      cancel()
      swallow = false
      press = {
        x,
        y,
        timer: setTimer(complete, delayMs),
      }
    },
    move(x, y) {
      if (press && Math.hypot(x - press.x, y - press.y) > slopPx) cancel()
    },
    /** pointerup / pointercancel: an unfinished press is abandoned; a finished one stays done. */
    up: cancel,
    /** The click after release: true when it belongs to a long press and must be ignored. */
    consumeClick() {
      const was = swallow
      swallow = false
      return was
    },
    /**
     * contextmenu: Android Chrome may send it before our timer (and follow it with a
     * pointercancel). During a touch press it completes the long press at once; during or after
     * one it must be prevented. A completed long press is never undone by the later cancel.
     * @returns {boolean} whether to preventDefault.
     */
    contextMenu() {
      if (press) complete()
      return swallow
    },
    shouldPreventContextMenu: () => swallow,
    dispose: cancel,
  }
}

/**
 * Whether a press anywhere folds a touch-expanded chip back: yes, unless the press is on that
 * same chip or inside the open detail card. Release events (pointerup, click, contextmenu) of
 * the long press itself never fold it: only a new press does.
 * @param {{expandedId:string|null, pressedChipId:string|null, inCard:boolean}} input
 */
export function foldsTouchExpansion({ expandedId, pressedChipId, inCard }) {
  if (!expandedId) return false
  if (inCard) return false
  return pressedChipId !== expandedId
}

/**
 * Whether a tap on an inline link was really a long press (touch held ≥ delayMs): its click must
 * not open the link (iOS may still deliver one after the callout is suppressed).
 * @param {{type:string, at:number}|null} press - the pointerdown on the link.
 */
export function isLongTouch(press, now, delayMs) {
  return !!press && press.type === 'touch' && now - press.at >= delayMs
}
