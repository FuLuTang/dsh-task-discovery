import { useEffect, useId, useRef, useState } from 'react'
import { pluralKey } from '../i18n/problems.js'
import { ErrorBoundary } from '../ui/ErrorBoundary.jsx'
import { useIsoLayoutEffect } from '../ui/hooks.js'
import { motionTrack } from './overflow-motion.js'
import { SuggestionItem } from './SuggestionItem.jsx'

export function MoreButton({ count, buttonRef, ...props }) {
  return (
    <button ref={buttonRef} type="button" className="tdx-item tdx-chip tdx-more" {...props}>
      {count > 0 && <span>+{count}</span>}
      <svg className="tdx-chevron" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
        <path d="M2 4.5 6 8.5l4-4" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  )
}

// Both directions use the expanded DOM. New chips grow beside the fixed toggle.
function unfold(list, plan, moreWidth, gap, reverse, finish) {
  const { widths, hidden, fits } = plan
  const total = widths.reduce((sum, w) => sum + w + gap, moreWidth)
  const rect = list.getBoundingClientRect()
  let left = fits ? (rect.width - total) / 2 : 0
  const limit = left + total - moreWidth - gap
  const origin = Math.max(0, limit - moreWidth)
  const foldedHeight = list.firstElementChild.getBoundingClientRect().height
  const chips = [...list.children].map(chip => {
    const i = Number(chip.dataset.chipIndex)
    const box = chip.getBoundingClientRect()
    const visible = i < widths.length
    const x = visible ? left : origin
    const w = visible ? widths[i] : moreWidth
    if (visible) left += w + gap
    return { chip, visible, x, w, width: box.width, y: rect.bottom - box.bottom,
      start: visible ? 0 : i === widths.length ? 0.06 : 0.49 }
  })
  const duration = hidden === 2 ? 380 : 340
  const wrapper = list.parentElement
  // Read geometry once. A single clock drives the layout and every transform,
  // including exact inverse scales for text on each rendered frame.
  const draw = track => {
    const height = track(foldedHeight, rect.height)
    wrapper.style.height = `${height}px`
    for (const { chip, visible, x, w, width, y, start } of chips) {
      const middle = !visible && y > 0
      const end = middle ? 0.54 : 1
      const dx = track(x, 0, start, end)
      const dy = y === 0 ? 0 : y * (rect.height - height) / (rect.height - foldedHeight)
      const offset = middle ? track(y, 0, 0.4) : dy
      // Don't slide a chip or its dismiss action underneath the stationary button.
      const clearance = Math.min(1, Math.max(0, (y - offset - foldedHeight) / gap))
      const room = limit - dx + clearance * (rect.width - limit)
      const scale = Math.max(1, Math.min(room, track(w, width, start, end))) / width
      chip.style.transform = `translate(${dx}px, ${offset}px) scaleX(${scale})`
      if (!visible) chip.style.opacity = track(0, 1, start, start + 0.12, false)
      for (const part of chip.children) {
        part.style.transform = `scaleX(${1 / scale})`
        if (!visible) part.style.opacity = track(0, 1, start + 0.19, start + 0.38, false)
      }
    }
  }
  let frame, position = reverse ? 1 : 0, painted = []
  const run = closing => {
    cancelAnimationFrame(frame)
    const from = position
    const snapshot = painted
    const distance = closing ? from : 1 - from
    const start = performance.now()
    const tick = now => {
      const progress = Math.min(1, Math.max(0, now - start) / Math.max(100, duration * distance))
      position = closing ? from * (1 - progress) : from + distance * progress
      const sample = motionTrack(progress, closing, from, snapshot)
      painted = []
      draw((...args) => {
        const value = sample(...args)
        painted.push(value)
        return value
      })
      if (progress < 1) frame = requestAnimationFrame(tick)
      else finish()
    }
    tick(start)
  }
  run(reverse)
  return {
    run,
    clear() {
      cancelAnimationFrame(frame)
      wrapper.style.height = ''
      for (const { chip } of chips) {
        chip.style.transform = chip.style.opacity = ''
        for (const part of chip.children) part.style.transform = part.style.opacity = ''
      }
    },
  }
}

export function OverflowRow({ items, env, plan, width, moreWidth, gap, roving, dismiss }) {
  const listId = useId()
  const root = useRef(null)
  const list = useRef(null)
  const button = useRef(null)
  const motion = useRef(null)
  const [open, setOpen] = useState(false)
  // Cached geometry and the ordered frame snapshot are valid for one layout only.
  const layout = JSON.stringify([items.map(item => item.id), width, moreWidth, plan.widths, plan.hidden, plan.fits])
  const [motionLayout, setMotionLayout] = useState(null)
  const moving = motionLayout === layout
  useIsoLayoutEffect(() => {
    if (motionLayout !== null && !moving) setMotionLayout(null)
  }, [motionLayout, moving])
  const stacked = open || moving
  const toggle = next => {
    if (motion.current) {
      motion.current.run(!next)
      setOpen(next)
      return
    }
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setMotionLayout(layout)
    setOpen(next)
  }
  useIsoLayoutEffect(() => {
    if (!moving) return
    motion.current = unfold(list.current, plan, moreWidth, gap, !open, () => setMotionLayout(null))
    return () => {
      motion.current.clear()
      motion.current = null
    }
  }, [moving])
  useEffect(() => {
    if (!open) return
    const outside = event => {
      if (!root.current?.contains(event.target) && !event.target.closest?.('.tdx-card')) toggle(false)
    }
    const escape = event => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      toggle(false)
      button.current?.focus({ preventScroll: true })
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', escape)
    }
  }, [open, layout])
  const label = open ? env.t('dock.more.collapse') : env.t(pluralKey('dock.more', plan.hidden, env.t), { count: plan.hidden })
  // Keep the folded button's hit area and inset, including when a short row is centred.
  const occupied = plan.widths.reduce((sum, w) => sum + w + gap, moreWidth)
  const inset = plan.fits ? Math.max(0, (width - occupied) / 2) : 0
  return (
    <div ref={root} className="tdx-overflow" data-stacked={stacked} data-center={plan.fits}
      style={{ '--tdx-toggle-width': `${moreWidth}px`, '--tdx-toggle-inset': `${inset}px` }}>
      <div id={listId} ref={list} className="tdx-overflow-list" role="list" aria-label={env.t('dock.region')} inert={moving}>
        {items.slice(0, stacked ? items.length : plan.widths.length).map((item, index) => (
          <ErrorBoundary key={item.id} label={`suggestion ${item.id}`} resetKey={item.title}>
            <SuggestionItem {...env} item={item} index={index} variant="chip" width={stacked ? undefined : plan.widths[index]}
              ref={roving.refFor(item.id)} onUse={env.use} onDismiss={dismiss} />
          </ErrorBoundary>
        ))}
      </div>
      <MoreButton buttonRef={button} count={plan.hidden} aria-label={label} aria-controls={listId}
        aria-expanded={open} onClick={() => toggle(!open)} />
    </div>
  )
}
