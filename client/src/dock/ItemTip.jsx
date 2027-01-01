// The small tip of a link, the × or the card's "Not interested" icon: the detail card's look,
// smaller (one or two lines), placed above / below its element, never taking the pointer.

import { useEffect, useRef, useState } from 'react'
import { CloseGlyph, ExternalGlyph, Icon, ThumbsDownGlyph } from '../ui/Icon.jsx'
import { FloatingCard } from '../ui/FloatingCard.jsx'

/** Pause before a tip shows (a pointer passing over does not flash it). */
export const TIP_DELAY_MS = 300

export function useDelayedTip(target) {
  const [shown, setShown] = useState(null)
  useEffect(() => {
    setShown(null)
    if (!target) return
    const timer = setTimeout(() => setShown(target), TIP_DELAY_MS)
    return () => clearTimeout(timer)
  }, [target])
  return shown === target && shown?.isConnected ? shown : null
}

const TIP_ICONS = {
  link: <ExternalGlyph size={12} />,
  session: <Icon name="message-square" size={12} plain />,
  skip: <CloseGlyph size={10} />,
  'not-interested': <ThumbsDownGlyph size={12} />,
}

/** @param {{target: Element, tip: {kind:string, text:string}, Portal: Function}} props */
export function ItemTip({ target, tip, Portal }) {
  const anchorRef = useRef(target)
  anchorRef.current = target
  const cardRef = useRef(null)
  return (
    <FloatingCard Portal={Portal} anchorRef={anchorRef} cardRef={cardRef} cardProps={{ role: 'tooltip' }} onClose={() => {}} className="tdx-card tdx-tip">
      <span className="tdx-tip-icon" aria-hidden="true">{TIP_ICONS[tip.kind]}</span>
      <span>{tip.text}</span>
    </FloatingCard>
  )
}
