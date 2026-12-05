// Modal dialog for editors (REVISION-4: a channel card opens its editor here). Rendered through
// the document portal; focus moves to the first editable field, Tab cycles inside, Escape closes
// (fields that use Escape to undo a draft stop it first). The caller says where focus goes after
// closing (`returnFocus`), because document.activeElement at open time is unreliable (Safari does
// not focus clicked buttons; an editor opened automatically after creating has no opener).

import { useEffect, useId, useRef } from 'react'
import { CloseGlyph } from '../../ui/Icon.jsx'

const TABBABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
const EDITABLE = 'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled])'

/**
 * @param {{Portal:any, title:string, closeLabel:string, onClose:()=>void, children:any, footer?:any,
 *   returnFocus?: () => (HTMLElement|null|undefined)}} props
 */
export function Dialog({ Portal, title, closeLabel, onClose, children, footer, returnFocus }) {
  const titleId = useId()
  const ref = useRef(null)
  const returnRef = useRef(returnFocus)
  returnRef.current = returnFocus

  useEffect(() => {
    const root = ref.current
    const first = root?.querySelector(`.tda-dialog-body ${EDITABLE.split(', ').join(', .tda-dialog-body ')}`)
      ?? [...(root?.querySelectorAll(TABBABLE) ?? [])].find(el => !el.classList.contains('tda-dialog-close'))
      ?? root?.querySelector(TABBABLE)
    first?.focus()
    return () => {
      requestAnimationFrame(() => {
        const target = returnRef.current?.()
        if (target && typeof target.focus === 'function' && target.isConnected) target.focus()
      })
    }
  }, [])

  const onKeyDown = (event) => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault()
      onClose()
      return
    }
    if (event.key !== 'Tab') return
    const items = [...(ref.current?.querySelectorAll(TABBABLE) ?? [])].filter(el => el.tabIndex >= 0)
    if (items.length === 0) return
    const first = items[0]
    const last = items[items.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  const body = (
    <div className="tda-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div ref={ref} className="tda-modal tda-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}>
        <div className="tda-dialog-head">
          <h2 id={titleId} className="tda-modal-title">{title}</h2>
          <button type="button" className="tda-dialog-close" aria-label={closeLabel} onClick={onClose}><CloseGlyph size={14} /></button>
        </div>
        <div className="tda-dialog-body">{children}</div>
        {footer ? <div className="tda-dialog-foot">{footer}</div> : null}
      </div>
    </div>
  )
  return Portal ? <Portal>{body}</Portal> : body
}
