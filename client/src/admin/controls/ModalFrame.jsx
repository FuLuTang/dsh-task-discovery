import { useLayoutEffect, useRef } from 'react'
import { modalKeyDown, restoreModalFocus, tabStops } from './modal-focus.js'

export function ModalFrame({ Portal, ...props }) {
  // Mount the focus effect inside the portal, even if its host appears later.
  return Portal ? <Portal><Frame {...props} /></Portal> : <Frame {...props} />
}

function Frame({ role, className = '', labelledBy, describedBy, initialFocus, returnFocus, onDismiss, children }) {
  const ref = useRef(null)
  const restore = useRef(returnFocus)
  restore.current = returnFocus
  useLayoutEffect(() => {
    const root = ref.current
    const stops = tabStops(root)
    const first = initialFocus(stops) ?? stops[0] ?? root
    first.focus()
    return () => {
      requestAnimationFrame(() => restoreModalFocus(root, restore.current))
    }
  }, [])

  return (
    <div className="tda-modal-backdrop" onMouseDown={event => {
      if (event.target === event.currentTarget) onDismiss()
    }}>
      <div ref={ref} className={`tda-modal ${className}`.trim()} role={role} tabIndex={-1}
        aria-modal="true" aria-labelledby={labelledBy} aria-describedby={describedBy}
        onKeyDown={event => modalKeyDown(event, onDismiss)}>
        {children}
      </div>
    </div>
  )
}
