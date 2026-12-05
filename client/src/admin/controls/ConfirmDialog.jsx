// Modal confirmation rendered through the document portal (the plugin page may clip fixed
// descendants). Focus moves into the dialog, Tab cycles inside it, Escape cancels, and focus
// returns to the opener on close.

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Button } from './basic.jsx'

/**
 * @param {import('react').FC|null} Portal - from useDocumentPortal().
 * @returns {[any, (options:{title:string, body?:string, list?:string[], confirm:string, cancel:string, danger?:boolean}) => Promise<boolean>]}
 *   `list`: consequences shown as a bullet list under the body.
 */
export function useConfirm(Portal) {
  const [request, setRequest] = useState(null)
  const ask = useCallback(options => new Promise((resolve) => {
    setRequest({ ...options, resolve, opener: document.activeElement })
  }), [])
  const close = (result) => {
    if (!request) return
    request.resolve(result)
    const opener = request.opener
    setRequest(null)
    if (opener && typeof opener.focus === 'function') requestAnimationFrame(() => opener.focus())
  }
  const element = request ? <ConfirmDialog Portal={Portal} request={request} onClose={close} /> : null
  return [element, ask]
}

function ConfirmDialog({ Portal, request, onClose }) {
  const titleId = useId()
  const bodyId = useId()
  const dialogRef = useRef(null)
  const cancelRef = useRef(null)

  useEffect(() => {
    // Destructive dialogs start on Cancel so Enter does not delete by accident.
    cancelRef.current?.focus()
  }, [])

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose(false)
      return
    }
    if (event.key !== 'Tab') return
    const focusable = dialogRef.current?.querySelectorAll('button:not([disabled])') ?? []
    if (focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  const body = (
    <div className="tda-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(false) }}>
      <div
        ref={dialogRef}
        className="tda-modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={request.body || request.list ? bodyId : undefined}
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId} className="tda-modal-title">{request.title}</h2>
        {request.body || request.list ? (
          <div id={bodyId} className="tda-modal-body">
            {request.body ? <p>{request.body}</p> : null}
            {request.list ? <ul className="tda-modal-list">{request.list.map(line => <li key={line}>{line}</li>)}</ul> : null}
          </div>
        ) : null}
        <div className="tda-modal-actions">
          <Button ref={cancelRef} onClick={() => onClose(false)}>{request.cancel}</Button>
          <Button variant={request.danger ? 'danger' : 'primary'} onClick={() => onClose(true)}>{request.confirm}</Button>
        </div>
      </div>
    </div>
  )
  return Portal ? <Portal>{body}</Portal> : body
}
