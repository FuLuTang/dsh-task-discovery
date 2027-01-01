import { useId } from 'react'
import { CloseGlyph } from '../../ui/Icon.jsx'
import { ModalFrame } from './ModalFrame.jsx'

function editorFocus(stops) {
  return stops.find(el => el.closest('.tda-dialog-body') && el.matches('input, textarea, select'))
    ?? stops.find(el => !el.classList.contains('tda-dialog-close'))
}

/**
 * An editor can open automatically without an opener. Resolve the card or fallback after closing.
 * @param {{Portal:any, title:string, closeLabel:string, onClose:()=>void, children:any, footer?:any,
 *   returnFocus?: () => (HTMLElement|null|undefined)}} props
 */
export function Dialog({ Portal, title, closeLabel, onClose, children, footer, returnFocus }) {
  const titleId = useId()
  return (
    <ModalFrame Portal={Portal} role="dialog" className="tda-dialog" labelledBy={titleId}
      initialFocus={editorFocus} returnFocus={returnFocus} onDismiss={onClose}>
      <div className="tda-dialog-head">
        <h2 id={titleId} className="tda-modal-title">{title}</h2>
        <button type="button" className="tda-dialog-close" aria-label={closeLabel} onClick={onClose}><CloseGlyph size={14} /></button>
      </div>
      <div className="tda-dialog-body">{children}</div>
      {footer ? <div className="tda-dialog-foot">{footer}</div> : null}
    </ModalFrame>
  )
}
