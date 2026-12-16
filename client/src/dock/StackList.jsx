// Vertical list: the new-conversation layout, and the expanded "N suggestions" list.
//
// 0.3 look (after ChatGPT's home suggestions): no border, no fill (a faint fill on hover), line
// icons, rows as wide as the composer card and left-aligned with it (nothing re-centres on
// removals or refills); × takes no room until the row is hovered or focused.
// Removal and arrival animate through stack-motion.js.

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { SuggestionItem } from './SuggestionItem.jsx'
import { ErrorBoundary } from '../ui/ErrorBoundary.jsx'
import { useRovingRemoval } from './useRovingRemoval.js'
import { nextSettleIn, reconcileSlots, settleSlots } from './stack-motion.js'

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

  return (
    <div className="tdx-stack-frame">
      <div
        id={id}
        className={className}
        role="list"
        aria-label={env.t('dock.region')}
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
                  sessionTitle={env.sessionTitle}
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
