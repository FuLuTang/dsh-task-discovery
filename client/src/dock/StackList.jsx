// Vertical list: the new-conversation layout, and the expanded "N suggestions" list.
//
// REVISION-4 look (after ChatGPT's home suggestions): no border, no fill (a faint fill on hover),
// 20px icons. The group is as wide as its longest entry (plus room for ×), centred, never wider
// than the composer: pure CSS (fit-content). While the pointer is inside, the width is locked in
// pixels so removing the longest entry cannot re-centre the group and move × under the pointer.
// Removal and arrival animate through stack-motion.js.

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { SuggestionItem } from './SuggestionItem.jsx'
import { ErrorBoundary } from '../ui/ErrorBoundary.jsx'
import { useRovingRemoval } from './useRovingRemoval.js'
import { nextSettleIn, reconcileSlots, settleSlots, shouldReleaseLock } from './stack-motion.js'

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

export function StackList({ items, env, id, className = 'tdx-stack' }) {
  const roving = useRovingRemoval(items, env.focusComposer)
  const [slots, setSlots] = useState(() => reconcileSlots([], items, Date.now(), { initial: true }))
  const first = useRef(true)

  useLayoutEffect(() => {
    if (first.current) { first.current = false; return }
    setSlots(prev => reconcileSlots(prev, items, Date.now(), { reducedMotion: reducedMotion() }))
  }, [items])

  useEffect(() => {
    const wait = nextSettleIn(slots, Date.now())
    if (wait === null) return undefined
    const timer = setTimeout(() => setSlots(prev => settleSlots(prev, Date.now())), wait + 10)
    return () => clearTimeout(timer)
  }, [slots])

  // Width lock while the pointer is inside the list. Released by a document-level check, not
  // only by pointerleave: when the element under the pointer is removed (× on a row, the card
  // closing under it) the browser sends no leave, and the lock used to stay for good.
  const listRef = useRef(null)
  const [locked, setLocked] = useState(null)
  const lock = () => {
    const el = listRef.current
    if (el && locked === null) setLocked(Math.ceil(el.getBoundingClientRect().width))
  }
  useEffect(() => {
    if (locked === null) return undefined
    const onMove = (event) => {
      const el = listRef.current
      if (!el) return
      if (shouldReleaseLock(el.getBoundingClientRect(), { x: event.clientX, y: event.clientY }, !!event.target?.closest?.('.tdx-card'))) setLocked(null)
    }
    const release = () => setLocked(null)
    document.addEventListener('pointermove', onMove, true)
    window.addEventListener('blur', release)
    document.documentElement.addEventListener('pointerleave', release)
    return () => {
      document.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('blur', release)
      document.documentElement.removeEventListener('pointerleave', release)
    }
  }, [locked])

  return (
    <div className="tdx-stack-frame">
      <div
        ref={listRef}
        id={id}
        className={className}
        role="list"
        aria-label={env.t('dock.region')}
        style={locked === null ? undefined : { width: locked }}
        onPointerEnter={(event) => { if (event.pointerType !== 'touch') lock() }}
        onPointerLeave={() => setLocked(null)}
      >
        {slots.map(slot => {
          const realIndex = items.findIndex(item => item.id === slot.item.id)
          const leaving = slot.phase === 'leave'
          return (
            <div
              key={slot.item.id}
              className="tdx-stack-slot"
              data-phase={slot.phase}
              inert={leaving || undefined}
              aria-hidden={leaving ? 'true' : undefined}
            >
              <div className="tdx-stack-slot-inner">
                <ErrorBoundary label={`suggestion ${slot.item.id}`} resetKey={slot.item.title}>
                <SuggestionItem
                  ref={leaving ? undefined : roving.refFor(slot.item.id)}
                  item={slot.item}
                  index={realIndex}
                  variant="stack"
                  leaving={leaving}
                  t={env.t}
                  localeId={env.localeId}
                  hoverCapable={env.hoverCapable}
                  Portal={env.Portal}
                  openSession={env.openSession}
                  onSessionFail={env.onSessionFail}
                  onUse={leaving ? () => false : env.use}
                  onDismiss={(it, i, info) => {
                    if (env.dismiss(it, i, info) === false) return false
                    roving.noteRemoval(i, items.length - 1)
                    return true
                  }}
                />
                </ErrorBoundary>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
