import { useEffect, useRef, useState } from 'react'
import { apiRequest } from '../api/http.js'

const reasons = ['done', 'outdated', 'irrelevant', 'incorrect', 'timing']

// Outside the disappearing list: even dismissing its last item allows optional feedback.
export function ReasonRow({ feedback, Portal, t, close }) {
  const { id, rect, floor, accepted } = feedback
  const ref = useRef(null)
  const [choice, setChoice] = useState(null)
  useEffect(() => {
    const timer = setTimeout(close, choice ? 420 : 5000)
    const outside = e => { if (!ref.current?.contains(e.target)) close() }
    const key = e => { if (e.key === 'Escape') close() }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    document.addEventListener('keydown', key, true)
    window.addEventListener('resize', close)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      document.removeEventListener('keydown', key, true)
      window.removeEventListener('resize', close)
    }
  }, [choice, close])
  const choose = reason => {
    if (choice) return
    setChoice(reason)
    void Promise.resolve(accepted).then(ok => ok && apiRequest('POST', `items/${encodeURIComponent(id)}/reason`, { body: { reason } })).catch(() => {})
  }
  const bottomEdge = Math.min(rect.bottom, floor - 6 || rect.bottom, window.innerHeight - 8)
  if (bottomEdge < 50) return null
  return <Portal>
    <div className="tdx-card tdx-reasons" ref={ref} role="group" aria-label={t('feedback.optional')}
      style={{ left: `clamp(8px, ${rect.left}px, 100vw - 468px)`, bottom: window.innerHeight - bottomEdge, maxHeight: bottomEdge - 6 }}>
      {choice ? <span role="status">✓ {t(`feedback.${choice}`)}</span> : reasons.map(reason => (
        <button type="button" key={reason} onMouseDown={e => e.preventDefault()} onClick={() => choose(reason)}>{t(`feedback.${reason}`)}</button>
      ))}
    </div>
  </Portal>
}
