import { useEffect, useRef, useState } from 'react'
import { motionStyle, prefersReducedMotion, ROW_MOTION_MS } from '../ui/motion.js'
import { focusAfterReason, sendReason, reasons } from './feedback.js'
import { watchLayer } from '../ui/overlay.js'

// Keep the exact floating card box even when the last suggestion disappears.
export function ReasonRow({ feedback, Portal, t, close, dockRef, focusComposer }) {
  const { left, top, width, height } = feedback.rect
  const ref = useRef(null)
  const [leaving, setLeaving] = useState(false)
  useEffect(() => {
    if (leaving) {
      if (prefersReducedMotion()) { close(); return }
      const timer = setTimeout(close, ROW_MOTION_MS)
      return () => clearTimeout(timer)
    }
    if (feedback.keyboard) ref.current?.querySelector('button')?.focus({ preventScroll: true })
    const cancel = () => setLeaving(true)
    const stop = watchLayer(ref.current, { anchor: dockRef.current?.querySelector('.tdx-overflow'),
      outside: cancel, escape: cancel, capture: true, includeAnchor: false })
    window.addEventListener('resize', cancel)
    return () => {
      stop?.()
      window.removeEventListener('resize', cancel)
    }
  }, [feedback, leaving, close, dockRef])
  const choose = (reason, event) => {
    if (leaving) return
    setLeaving(true)
    void sendReason(feedback, reason)
    focusAfterReason(event.detail, dockRef.current, feedback.index, focusComposer)
  }
  return <Portal>
    <div className="tdx-card tdx-reasons" ref={ref} role="group" aria-label={t('feedback.optional')}
      data-leaving={leaving} style={{ ...motionStyle, left, top, width, height }}>
      {[...reasons, 'skip'].map(reason => (
        <button type="button" key={reason} disabled={leaving} onMouseDown={e => e.preventDefault()} onClick={event => choose(reason, event)}>{t(`feedback.${reason}`)}</button>
      ))}
    </div>
  </Portal>
}
