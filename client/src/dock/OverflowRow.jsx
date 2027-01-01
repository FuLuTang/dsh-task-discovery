import { useEffect, useId, useRef, useState } from 'react'
import { pluralKey } from '../i18n/problems.js'
import { ErrorBoundary } from '../ui/ErrorBoundary.jsx'
import { useIsoLayoutEffect } from '../ui/hooks.js'
import { COLLAPSED_TOGGLE_WIDTH, groupWidths, motionTrack } from './overflow-motion.js'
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

export { COLLAPSED_TOGGLE_WIDTH }

// Re-centre the whole group at its current width, including hover growth and every
// animation frame. A fixed resting offset would make the group drift to one side.
export const centreOffset = (available, rest, edge = rest) =>
  Math.max(0, Math.min(Math.floor((available - rest) / 2), available - edge))

// Both directions use the expanded DOM. The toggle follows the group's bottom-right
// corner, not the corner of the composer.
function unfold(list, plan, moreWidth, folded, gap, available, reverse, finish) {
  const first = list.firstElementChild
  if (!first) {
    finish()
    return { run() {}, clear() {} }
  }
  const { widths, hidden } = plan
  const rect = list.getBoundingClientRect()
  const foldedLimit = Math.max(0, folded - moreWidth - gap)
  let left = 0
  const foldedHeight = first.getBoundingClientRect().height
  const spanY = Math.max(1, rect.height - foldedHeight)
  const chips = [...list.children].map(chip => {
    const i = Number(chip.dataset.chipIndex)
    const box = chip.getBoundingClientRect()
    const visible = i < widths.length
    const width = Math.max(1, box.width)
    const w = visible ? widths[i] : Math.min(moreWidth, width)
    const x = visible ? left : Math.max(0, foldedLimit - w)
    if (visible) left += w + gap
    return { chip, visible, x, w, width, y: rect.bottom - box.bottom,
      start: visible ? 0 : i === widths.length ? 0.06 : 0.49 }
  })
  const duration = hidden === 2 ? 380 : 340
  const wrapper = list.parentElement
  // Read geometry once. A single clock drives the layout and every transform,
  // including exact inverse scales for text on each rendered frame.
  const draw = track => {
    const height = track(foldedHeight, rect.height)
    const edge = track(folded, rect.width, 0, 1, false)
    const toggleWidth = track(moreWidth, COLLAPSED_TOGGLE_WIDTH, 0, 1, false)
    const limit = edge - toggleWidth - gap
    wrapper.style.width = `${edge}px`
    wrapper.style.marginInlineStart = `${centreOffset(available, edge)}px`
    wrapper.lastElementChild.style.width = `${toggleWidth}px`
    wrapper.style.height = `${height}px`
    for (const { chip, visible, x, w, width, y, start } of chips) {
      const middle = !visible && y > 0
      const end = middle ? 0.54 : 1
      const dx = track(x, 0, start, end)
      const dy = y === 0 ? 0 : y * (rect.height - height) / spanY
      const offset = middle ? track(y, 0, 0.4) : dy
      // Don't slide a chip or its dismiss action underneath the stationary button.
      const clearance = Math.min(1, Math.max(0, (y - offset - foldedHeight) / gap))
      const room = Math.max(1, limit - dx + clearance * (Math.max(folded, rect.width) - limit))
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
      wrapper.style.width = ''
      wrapper.lastElementChild.style.width = ''
      for (const { chip } of chips) {
        chip.style.transform = chip.style.opacity = ''
        for (const part of chip.children) part.style.transform = part.style.opacity = ''
      }
    },
  }
}

export function OverflowRow({ items, env, plan, width, natural, gap, roving, dismiss, active, dismissSpace }) {
  const { moreWidth, naturals } = natural
  const { folded, expanded } = groupWidths(plan.widths, natural, width, gap)
  const listId = useId()
  const root = useRef(null)
  const list = useRef(null)
  const button = useRef(null)
  const motion = useRef(null)
  const settle = useRef(false)
  const [open, setOpen] = useState(false)
  // Cached geometry and the ordered frame snapshot are valid for one layout only.
  const layout = JSON.stringify([items.map(item => item.id), width, moreWidth, naturals, plan.widths, plan.hidden])
  const [motionLayout, setMotionLayout] = useState(null)
  const moving = motionLayout === layout
  useIsoLayoutEffect(() => {
    if (motionLayout !== null && !moving) setMotionLayout(null)
  }, [motionLayout, moving])
  const stacked = open || moving
  // Keep the same outer width on every row. Only the last shares it with the toggle;
  // its title shortens only if the two cannot fit even after widening the group.
  const last = items.length - 1
  const extra = moving ? 0 : Math.min(dismissSpace, Math.max(0, width - folded))
  const grown = active >= 0 ? (naturals[active] ?? 0) + dismissSpace + (active === last ? gap + COLLAPSED_TOGGLE_WIDTH : 0) : 0
  const shared = open && !moving ? Math.min(width, Math.max(expanded, grown)) : expanded
  const rowWidth = i => (i === last ? shared - gap - COLLAPSED_TOGGLE_WIDTH : shared)
  const edge = open ? shared
    : folded + (active >= 0 && active < plan.widths.length ? extra : 0)
  const offset = centreOffset(width, edge)
  // Set after every commit, outside React's style diff: the unfold animation writes it per frame.
  useIsoLayoutEffect(() => { if (!moving) root.current.style.marginInlineStart = `${offset}px` })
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
    motion.current = unfold(list.current, plan, moreWidth, folded, gap, width, !open, () => {
      settle.current = true
      setMotionLayout(null)
    })
    return () => {
      motion.current.clear()
      motion.current = null
    }
  }, [moving])
  // The transforms have already reached the destination. Commit the matching
  // inline chip widths before re-enabling hover transitions.
  useIsoLayoutEffect(() => {
    if (moving || !settle.current) return
    settle.current = false
    root.current.setAttribute('data-settling', '')
    void root.current.offsetWidth
    root.current.removeAttribute('data-settling')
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
  return (
    <div ref={root} className="tdx-overflow" data-stacked={stacked} data-moving={moving}
      style={{
        '--tdx-group-width': `${moving ? (open ? expanded : folded) : edge}px`,
        '--tdx-expanded-width': `${moving ? expanded : edge}px`,
        '--tdx-toggle-width': `${moreWidth}px`,
        '--tdx-toggle-collapsed': `${COLLAPSED_TOGGLE_WIDTH}px`,
        '--tdx-overflow-gap': `${gap}px`,
      }}>
      <div id={listId} ref={list} className="tdx-overflow-list" role="list" aria-label={env.t('dock.region')} inert={moving}>
        {items.slice(0, stacked ? items.length : plan.widths.length).map((item, index) => (
          <ErrorBoundary key={item.id} label={`suggestion ${item.id}`} resetKey={item.title}>
            <SuggestionItem {...env} item={item} index={index} variant="chip"
              width={stacked
                ? rowWidth(index)
                : plan.widths[index] + (index === active && !moving ? extra : 0)}
              ref={roving.refFor(item.id)} onUse={env.use} onDismiss={dismiss} />
          </ErrorBoundary>
        ))}
      </div>
      <MoreButton buttonRef={button} count={plan.hidden} data-scope={items[open ? items.length - 1 : plan.widths.length - 1]?.scope} aria-label={label} aria-controls={listId}
        aria-expanded={open} onClick={() => toggle(!open)} />
    </div>
  )
}
