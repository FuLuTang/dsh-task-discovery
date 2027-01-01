import { useEffect, useRef, useState } from 'react'
import { focusAfterReason, sendReason, reasons } from './feedback.js'

// Keep the exact floating card box even when the last suggestion disappears.
export function ReasonRow({ feedback, Portal, t, close, dockRef, focusComposer }) {
  const { left, top, width, height } = feedback.rect
  const ref = useRef(null)
  const [leaving, setLeaving] = useState(false)
  useEffect(() => {
    if (leaving) {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) { close(); return }
      const timer = setTimeout(close, 180)
      return () => clearTimeout(timer)
    }
    if (feedback.keyboard) ref.current?.querySelector('button')?.focus({ preventScroll: true })
    const cancel = () => setLeaving(true)
    const outside = e => { if (!ref.current?.contains(e.target)) cancel() }
    const key = e => { if (e.key === 'Escape') { e.stopPropagation(); cancel() } }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', key, true)
    window.addEventListener('resize', cancel)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', key, true)
      window.removeEventListener('resize', cancel)
    }
  }, [feedback, leaving, close])
  const choose = (reason, event) => {
    if (leaving) return
    setLeaving(true)
    void sendReason(feedback, reason)
    focusAfterReason(event.detail, dockRef.current, feedback.index, focusComposer)
  }
  return <Portal>
    <div className="tdx-card tdx-reasons" ref={ref} role="group" aria-label={t('feedback.optional')}
      data-leaving={leaving} style={{ left, top, width, height }}>
      {[...reasons, 'skip'].map(reason => (
        <button type="button" key={reason} disabled={leaving} onMouseDown={e => e.preventDefault()} onClick={event => choose(reason, event)}>{t(`feedback.${reason}`)}</button>
      ))}
    </div>
  </Portal>
}
