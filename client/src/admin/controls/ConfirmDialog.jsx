import { useCallback, useId, useRef, useState } from 'react'
import { Button } from './basic.jsx'
import { ModalFrame } from './ModalFrame.jsx'

/**
 * @param {import('react').FC|null} Portal - from useDocumentPortal().
 * @returns {[any, (options:{title:string, body?:string, list?:string[], confirm:string, cancel:string, danger?:boolean}) => Promise<boolean>]}
 *   `list`: consequences shown as a bullet list under the body.
 */
export function useConfirm(Portal) {
  const [request, setRequest] = useState(null)
  const ask = useCallback(options => new Promise(resolve => setRequest({ ...options, resolve })), [])
  const close = result => {
    request.resolve(result)
    setRequest(null)
  }
  return [request ? <ConfirmDialog Portal={Portal} request={request} onClose={close} /> : null, ask]
}

function ConfirmDialog({ Portal, request, onClose }) {
  const titleId = useId()
  const bodyId = useId()
  const [opener] = useState(() => document.activeElement)
  // Start on Cancel so pressing Enter again never confirms a deletion.
  const cancelRef = useRef(null)
  return (
    <ModalFrame Portal={Portal} role="alertdialog" labelledBy={titleId}
      describedBy={request.body || request.list ? bodyId : undefined}
      initialFocus={() => cancelRef.current} returnFocus={() => opener} onDismiss={() => onClose(false)}>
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
    </ModalFrame>
  )
}
