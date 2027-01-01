// Single-row layout for conversations that already have turns.
//
// A hidden measuring layer renders every chip at natural width plus a probe chip whose
// title is fifteen CJK characters; planStrip() reserves a +N toggle only on overflow.
//
// Expansion (the user's rule): show every title in full when it fits; otherwise give the chip
// under the pointer (or keyboard focus) its full width while the others shrink towards icon +
// ~15 characters on both sides. Guarded against misclicks (clicking a chip is irreversible):
//  - it starts as soon as the pointer is on a chip's main body (no delay since revision 3);
//  - never from ↗ or ×, and never from mouse/touch or programmatic focus (keyboard only);
//  - expandUnderPointer() rejects any layout that would leave the pointer anywhere but the same
//    chip's main body; then nothing moves and the hover card shows the full text.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useElementWidth, useIsoLayoutEffect } from '../ui/hooks.js'
import { MoreButton, OverflowRow } from './OverflowRow.jsx'
import { hoverLeaveWatch, openDetailCard } from './hover-leave.js'
import { RECHECK_DELAY_MS, actionZone, itemsShifted, lockedRowOffset, rowAlignment, expandUnderPointer, expansionRecheck, hoverStep, inDeadZone, planSuggestionStrip, pointerTarget, samePointerTarget } from './row-layout.js'
import { currentModality, shouldExpandOnFocus } from '../ui/input-guard.js'
import { SuggestionItem } from './SuggestionItem.jsx'
import { useRovingRemoval } from './useRovingRemoval.js'
import { rowTransitions } from './stack-motion.js'
import { foldsTouchExpansion } from '../ui/long-press.js'
import { ErrorBoundary } from '../ui/ErrorBoundary.jsx'

const GAP_PX = 6
/** Leave room for the action after a leading date. */
const MIN_PROBE = { id: '__probe__', title: '一二三四五六七八九十甲乙丙丁戊', prompt: '', detail: '', icon: '', channelName: '', verifiedAt: null }
const noop = () => {}

function useNaturalWidths(items, measureEl, containerWidth, toggleCount) {
  const [widths, setWidths] = useState(null)
  const measure = useCallback(() => {
    const layer = measureEl.current
    if (!layer) return
    const nodes = [...layer.children]
    if (nodes.length !== items.length + 2) return
    // ResizeObserver reports layout pixels, not the zoomed viewport rectangle.
    // Round up before layout floors widths: losing even 1px can ellipsize a title that fits.
    const read = el => Math.ceil(parseFloat(getComputedStyle(el).width))
    const probe = nodes[items.length]
    // Trailing-button zone of each chip (↗, ×, end padding): the pointer must not land there.
    const actionZone = (el) => {
      const first = el.querySelector('.tdx-item-action')
      if (!first) return 0
      const box = el.getBoundingClientRect()
      return box.width ? (box.right - first.getBoundingClientRect().left) * read(el) / box.width : 0
    }
    const style = getComputedStyle(probe)
    const next = {
      naturals: nodes.slice(0, items.length).map(read),
      minWidth: read(probe),
      dismissSpace: Math.max(0, actionZone(probe) + parseFloat(style.columnGap)
        - parseFloat(style.paddingInlineEnd) - parseFloat(style.borderInlineEndWidth)),
      moreWidth: read(nodes[items.length + 1]),
      actions: nodes.slice(0, items.length).map(actionZone),
    }
    const same = prev => prev && prev.minWidth === next.minWidth && prev.dismissSpace === next.dismissSpace && prev.moreWidth === next.moreWidth && prev.naturals.join() === next.naturals.join() && prev.actions.join() === next.actions.join()
    setWidths(prev => (same(prev) ? prev : next))
  }, [items, measureEl])

  // Re-measure on item changes and on container resizes (font size can follow the column width).
  useIsoLayoutEffect(measure, [measure, containerWidth, toggleCount])
  // Web fonts arriving late change text widths.
  useIsoLayoutEffect(() => {
    let live = true
    document.fonts?.ready?.then(() => { if (live) measure() })
    return () => { live = false }
  }, [measure])
  return widths
}

export function RowStrip({ items: candidates, env }) {
  const [rootRef, width] = useElementWidth()
  const measureRef = useRef(null)
  const [toggleCount, setToggleCount] = useState(1)
  const measured = useNaturalWidths(candidates, measureRef, width, toggleCount)
  const { items, natural, plan } = useMemo(
    () => planSuggestionStrip(candidates, measured, width, GAP_PX), [candidates, measured, width],
  )
  const roving = useRovingRemoval(items, env.focusComposer)
  useIsoLayoutEffect(() => { if (plan?.hidden) setToggleCount(plan.hidden) }, [plan?.hidden])
  // {id, x}: the entry to give full width, and the pointer x that asked for it (null = keyboard).
  // Widths are derived every render, so a live update re-checks the pointer rule (expandUnderPointer)
  // instead of reusing stale widths.
  const [expanded, setExpanded] = useState(null)
  const expandedIndex = expanded ? items.findIndex(item => item.id === expanded.id) : -1
  const layoutInput = plan && !plan.hidden
    ? { naturals: natural.naturals, minWidth: natural.minWidth, available: width, gap: GAP_PX, actionWidths: natural.actions }
    : null
  // Let neighbours on both sides make room for × through the same hover expansion
  // as a truncated title. Only the target width changes, not the layout algorithm.
  const expandAt = (index, x) => expandUnderPointer({
    ...layoutInput,
    baseWidths: plan.widths,
    naturals: env.hoverCapable ? layoutInput.naturals.map((n, i) => (i === index ? n + natural.dismissSpace : n)) : layoutInput.naturals,
    index, x,
  })
  const expandedWidths = layoutInput && expandedIndex >= 0
    ? expandAt(expandedIndex, expanded.x)
    : null
  const widths = plan && !plan.fits && !plan.hidden ? (expandedWidths ?? plan.widths) : null

  // Removal / arrival motion (REVISION-4, like the vertical list): a removed chip fades out where
  // it was (an absolutely placed copy, so it takes no room), the others glide to their new place
  // (FLIP on transform), a new chip fades in. 180ms; nothing with reduced motion.
  const chipLayout = useRef(null) // id → {left, width} of the last committed render
  const [leavingChips, setLeavingChips] = useState([])
  const [enteringIds, setEnteringIds] = useState(() => new Set())
  const lastItems = useRef(items)
  useIsoLayoutEffect(() => {
    const row = rowEl.current
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    const prevLayout = chipLayout.current
    const prevItems = lastItems.current
    lastItems.current = items
    if (!row) { chipLayout.current = null; return }
    const rowLeft = row.getBoundingClientRect().left
    const next = new Map()
    for (const el of [...row.children].filter(child => child.hasAttribute('data-chip-index'))) {
      const item = items[Number(el.getAttribute('data-chip-index'))]
      if (!item) continue
      const rect = el.getBoundingClientRect()
      next.set(item.id, { left: rect.left - rowLeft, width: rect.width, el })
    }
    chipLayout.current = next
    if (!prevLayout || reduced || prevItems === items) return
    const change = rowTransitions([...prevLayout.keys()], items.map(item => item.id))
    if (change.leaving.length === 0 && change.entering.length === 0) return
    for (const id of change.staying) {
      const was = prevLayout.get(id)
      const now = next.get(id)
      if (!was || !now || Math.abs(was.left - now.left) < 0.5) continue
      const el = now.el
      el.style.transition = 'none'
      el.style.transform = `translateX(${was.left - now.left}px)`
      void el.getBoundingClientRect()
      el.style.transition = 'transform 180ms ease'
      el.style.transform = ''
      setTimeout(() => { if (el.style.transform === '') el.style.transition = '' }, 220)
    }
    const byId = new Map(prevItems.map(item => [item.id, item]))
    const gone = change.leaving
      .map(id => ({ item: byId.get(id), ...prevLayout.get(id) }))
      .filter(entry => entry.item)
      .map(({ item, left, width }) => ({ item, left, width }))
    // Each batch clears itself; a later change must not cancel an earlier batch's cleanup.
    if (gone.length) setLeavingChips(prev => [...prev, ...gone])
    if (change.entering.length) setEnteringIds(prev => new Set([...prev, ...change.entering]))
    const timer = setTimeout(() => {
      motionTimers.current.delete(timer)
      setLeavingChips(prev => prev.filter(entry => !gone.includes(entry)))
      setEnteringIds(prev => new Set([...prev].filter(id => !change.entering.includes(id))))
    }, 200)
    motionTimers.current.add(timer)
    return undefined
  }, [items, widths, plan?.hidden])
  const motionTimers = useRef(new Set())
  useEffect(() => () => { for (const timer of motionTimers.current) clearTimeout(timer) }, [])

  // Centred row under a resting pointer: lock its horizontal offset while the pointer is inside,
  // and treat a change in the suggestions themselves (live update) like a removal: clicks are
  // briefly ignored (env.noteShift → the same guard as after ×). Re-centred on leave.
  const [lockedOffset, setLockedOffset] = useState(null)
  const align = rowAlignment(plan)
  const contentWidth = plan?.fits ? plan.widths.reduce((a, b) => a + b, 0) + GAP_PX * Math.max(0, items.length - 1) : 0
  const lockPad = align === 'center' ? lockedRowOffset({ locked: lockedOffset, contentWidth, available: width }) : null
  const idsKey = items.map(item => item.id).join('\n')
  const prevIds = useRef(null)
  useIsoLayoutEffect(() => {
    const next = idsKey ? idsKey.split('\n') : []
    if (pointerInside.current && itemsShifted(prevIds.current, next)) env.noteShift?.()
    prevIds.current = next
  }, [idsKey])
  const onRowPointerEnter = (event) => {
    if (!rowEl.current?.contains(event.target)) return
    if (event.pointerType === 'touch' || align !== 'center') return
    if (lockPad !== null) return
    const row = event.currentTarget
    const first = row.querySelector('[data-chip-index]')
    if (first) setLockedOffset(Math.max(0, first.getBoundingClientRect().left - row.getBoundingClientRect().left))
  }
  const shownIndex = expandedWidths ? expandedIndex : -1

  // Pointer expansion starts as soon as the pointer is on a chip's main body, never from ↗ or ×,
  // and is accepted only when the pointer stays on that chip's body afterwards; otherwise the
  // layout stays as it is and the hover card (still delayed) shows the text.
  const pending = useRef(null)
  const pointerInside = useRef(false)
  const lastX = useRef(null)
  const cancelPending = () => {
    if (pending.current) clearTimeout(pending.current.timer)
    pending.current = null
  }
  useEffect(() => cancelPending, [])

  // Misclick guards for immediate expansion (pure rules in row-layout.js):
  //  - hoverRef: once the pointer touched an entry's ↗ / ×, that entry does not expand until the
  //    pointer leaves it (hoverStep);
  //  - deadZone: after an expansion, body clicks where that entry's ↗ / × were just before are
  //    ignored until the pointer leaves the entry (inDeadZone).
  const hoverRef = useRef(null)
  const deadZone = useRef(null)
  const rowEl = useRef(null)

  // Expansion re-check (pure rule: expansionRecheck in row-layout.js). tryExpand records the
  // client point and what was under it at that moment; both checks look at that same point:
  //  - right after the expansion lands (the layout moved under a resting pointer);
  //  - once more after the width transition (~200ms), unless the pointer has since moved more than
  //    RECHECK_MOVE_PX: moving on towards a link or × is normal use, not a misclick.
  // If that point no longer shows the same part of the same chip, the expansion is dropped and
  // the chip will not expand again until the pointer leaves it.
  const lastPoint = useRef(null)
  const recheck = useRef(null)

  const tryExpand = (index, x, target) => {
    if (!layoutInput || index < 0 || index >= items.length) return
    if (!expandAt(index, x)) return
    if (x !== null && widths) deadZone.current = actionZone(widths, GAP_PX, index, natural.actions[index] ?? 0)
    recheck.current = x !== null && target && lastPoint.current
      ? { index, before: pointerTarget(target), point: { ...lastPoint.current } }
      : null
    setExpanded({ id: items[index].id, x })
  }

  const verifyAtExpansionPoint = () => {
    const pending = recheck.current
    if (!pending || typeof document.elementFromPoint !== 'function') return
    const after = pointerTarget(document.elementFromPoint(pending.point.x, pending.point.y))
    if (!samePointerTarget(pending.before, after)) {
      recheck.current = null
      hoverRef.current = { index: pending.index, touchedAction: true }
      setExpanded(null)
    }
  }
  useIsoLayoutEffect(() => {
    if (!recheck.current || !expanded) return undefined
    verifyAtExpansionPoint()
    const timer = setTimeout(() => {
      const pending = recheck.current
      if (pending && expansionRecheck(pending.point, lastPoint.current) === 'verify') verifyAtExpansionPoint()
      recheck.current = null
    }, RECHECK_DELAY_MS)
    return () => clearTimeout(timer)
  }, [expanded])

  const onPointerMove = (event) => {
    // Moves inside the portaled detail card bubble here through React: they are not row moves.
    if (!rowEl.current?.contains(event.target)) return
    const rowLeft = event.currentTarget.getBoundingClientRect().left
    lastX.current = event.clientX - rowLeft
    lastPoint.current = { x: event.clientX, y: event.clientY }
    // Moving on after an expansion cancels the delayed re-check (see expansionRecheck).
    if (recheck.current && expansionRecheck(recheck.current.point, lastPoint.current) === 'skip') recheck.current = null
    if (event.pointerType === 'touch' || !env.hoverCapable || !widths) return
    const target = pointerTarget(event.target)
    // Inline links (web and conversation) count as buttons like ↗ / ×: no expansion from them.
    const step = hoverStep(hoverRef.current, { index: target.index, onAction: target.part !== 'body', shownIndex })
    if (step.changedEntry) deadZone.current = null
    hoverRef.current = step.state
    if (step.decision === 'expand') tryExpand(target.index, lastX.current, event.target)
  }
  // Leaving the row while its detail card is open (the pointer heads for the card, across the
  // gap, or moves inside it) keeps the chip expanded and the card where it is; the row returns to
  // its base layout only once the pointer is on neither and the card has closed (hoverLeaveWatch).
  const leaveWatch = useRef(null)
  const stopLeaveWatch = () => { leaveWatch.current?.stop(); leaveWatch.current = null }
  useEffect(() => stopLeaveWatch, [])
  const finishLeave = () => {
    stopLeaveWatch()
    pointerInside.current = false
    setLockedOffset(null)
    lastX.current = null
    hoverRef.current = null
    deadZone.current = null
    lastPoint.current = null
    recheck.current = null
    cancelPending()
    // The pointer is gone, so restoring the base layout cannot move anything under it.
    setExpanded(prev => (prev && prev.x !== null ? null : prev))
  }
  const onPointerLeave = (event) => {
    if (event?.pointerType === 'touch') return finishLeave()
    if (leaveWatch.current) return
    if (!openDetailCard()) return finishLeave()
    leaveWatch.current = hoverLeaveWatch({ row: event.currentTarget, card: openDetailCard, onGone: finishLeave })
  }
  const markInside = event => {
    if (!event.currentTarget.contains(event.target)) return // portaled card
    stopLeaveWatch()
    pointerInside.current = true
  }
  const onFocusExpand = (index, event) => {
    if (index === null) {
      if (expanded && expanded.x === null && !expanded.touch) setExpanded(null)
      return
    }
    const target = event?.target
    let focusVisible = false
    try { focusVisible = !!target?.matches?.(':focus-visible') } catch { focusVisible = false }
    if (!shouldExpandOnFocus({ modality: currentModality(), focusVisible, programmatic: Date.now() < programmaticUntil.current })) return
    // A pointer resting inside the row would see the layout move under it: keep it still.
    if (pointerInside.current) return
    cancelPending()
    tryExpand(index, null)
  }
  // Touch long press = the hover expansion (REVISION-4). The finger lifts before anything else can
  // be tapped, so no pointer check applies; the next press outside that chip folds it back.
  const onLongPress = (index) => {
    if (!layoutInput || index < 0 || index >= items.length) return
    if (expandAt(index, null)) setExpanded({ id: items[index].id, x: null, touch: true })
  }
  // A touch expansion stays until a new press elsewhere (another chip, the page) or a scroll; the
  // release events of the long press itself (pointerup, click, contextmenu) never fold it.
  useEffect(() => {
    if (!expanded?.touch) return undefined
    const onDown = (event) => {
      const chip = event.target.closest?.('[data-chip-index]')
      const pressedChipId = chip ? items[Number(chip.getAttribute('data-chip-index'))]?.id ?? null : null
      if (foldsTouchExpansion({ expandedId: expanded.id, pressedChipId, inCard: !!event.target.closest?.('.tdx-card') })) setExpanded(null)
    }
    const onScroll = (event) => {
      if (event.target?.closest?.('.tdx-card')) return
      setExpanded(null)
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('scroll', onScroll, true)
    }
  }, [expanded, items])

  // Focus moved by code right after a removal (useRovingRemoval) must not reflow the row.
  const programmaticUntil = useRef(0)
  // The two layouts mount different lists. Keep the identity, not the old
  // index, and don't steal focus if the user moved outside the strip.
  const focused = useRef(null)
  const [hoverId, setHoverId] = useState(null)
  const [focusId, setFocusId] = useState(null)
  const active = env.hoverCapable ? items.findIndex(item => item.id === (hoverId ?? focusId)) : -1
  const dismissSpace = active >= 0 ? natural?.dismissSpace ?? 0 : 0
  const rememberFocus = event => {
    const node = event.target
    if (!event.currentTarget.contains(node)) return
    const chip = node.closest('[data-chip-index]')
    setFocusId(chip && node.matches(':focus-visible') ? items[Number(chip.dataset.chipIndex)]?.id : null)
    const id = chip ? items[Number(chip.dataset.chipIndex)]?.id : items[plan?.widths.length]?.id
    focused.current = { node, id, strip: event.currentTarget }
  }
  useIsoLayoutEffect(() => {
    const saved = focused.current
    if (!saved || saved.node.isConnected) return
    focused.current = null
    if (document.activeElement !== document.body) return
    const index = items.findIndex(item => item.id === saved.id)
    if (index < 0) return // removal is handled separately by useRovingRemoval
    const target = saved.strip.querySelector(`[data-chip-index="${index}"] .tdx-item-hit`)
      ?? saved.strip.querySelector('.tdx-overflow > .tdx-more')
    programmaticUntil.current = Date.now() + 1000
    target?.focus({ preventScroll: true })
    // When the toggle stands in for a hidden chip, keep that chip's identity
    // until focus actually leaves the toggle (e.g. a resize back to wide).
    if (focused.current?.node === target) focused.current.id = saved.id
  }, [plan?.hidden, idsKey])

  /** Body click on a chip: ignored inside the armed dead zone, else the normal use path. */
  const useChip = (item, index, info) => {
    if (info?.pointerType && Number.isFinite(info.clientX) && rowEl.current) {
      const x = info.clientX - rowEl.current.getBoundingClientRect().left
      if (inDeadZone(deadZone.current, index, x)) return false
    }
    return env.use(item, index, info)
  }

  const dismiss = (item, index, info) => {
    if (env.dismiss(item, index, info) === false) return false
    programmaticUntil.current = Date.now() + 1000
    roving.noteRemoval(index, items.length - 1)
    cancelPending()
    setExpanded(null)
    return true
  }

  // Keep the open list mounted during the pre-paint measurement of a changed item count.
  const previousOverflow = useRef(null)
  useIsoLayoutEffect(() => {
    if (plan) previousOverflow.current = plan.hidden ? body : null
  })
  let body = null
  if (plan?.hidden) {
    body = <OverflowRow items={items} env={env} plan={plan} width={width} natural={natural} gap={GAP_PX} roving={roving} dismiss={dismiss} active={active} dismissSpace={dismissSpace} />
  } else if (!plan && previousOverflow.current) {
    body = previousOverflow.current
  } else {
    // Keep the entry point fixed. Only spend space to the right of a locked row.
    const extra = plan?.fits ? Math.min(dismissSpace, Math.max(0, width - contentWidth - (lockPad ?? 0))) : 0
    body = (
      <div
        ref={rowEl}
        className="tdx-row"
        role="list"
        aria-label={env.t('dock.region')}
        data-measured={plan ? 'true' : 'false'}
        data-align={lockPad === null ? align : 'locked'}
        style={lockPad === null ? undefined : { paddingInlineStart: lockPad }}
        onPointerEnter={onRowPointerEnter}
        onPointerMove={onPointerMove}
      >
        {items.map((item, index) => (
          <ErrorBoundary key={item.id} label={`suggestion ${item.id}`} resetKey={item.title}>
          <SuggestionItem
            ref={roving.refFor(item.id)}
            item={item}
            index={index}
            variant="chip"
            width={widths ? widths[index] : plan ? plan.widths[index] + (active === index ? extra : 0) : undefined}
            t={env.t}
            localeId={env.localeId}
            hoverCapable={env.hoverCapable}
            Portal={env.Portal}
            openSession={env.openSession}
            onSessionFail={env.onSessionFail}
            sessionTitle={env.sessionTitle}
            onUse={useChip}
            onDismiss={dismiss}
            onExpand={onFocusExpand}
            onLongPress={env.hoverCapable ? undefined : onLongPress}
            phase={enteringIds.has(item.id) ? 'enter' : undefined}
          />
          </ErrorBoundary>
        ))}
        {leavingChips.map(entry => (
          <div
            key={`leaving:${entry.item.id}`}
            className="tdx-chip-leaving"
            style={{ left: entry.left, width: entry.width }}
            aria-hidden="true"
            inert
          >
            <SuggestionItem
              item={entry.item}
              index={-1}
              variant="chip"
              width={entry.width}
              measuring
              t={env.t}
              localeId={env.localeId}
              hoverCapable={env.hoverCapable}
              Portal={null}
              onUse={noop}
              onDismiss={noop}
            />
          </div>
        ))}
      </div>
    )
  }

  return (
    <div ref={rootRef} className="tdx-strip" onPointerEnter={markInside} onPointerMoveCapture={markInside}
      onPointerOver={event => {
        if (env.hoverCapable && event.pointerType !== 'touch' && event.currentTarget.contains(event.target)) {
          const chip = event.target.closest('[data-chip-index]')
          setHoverId(chip ? items[Number(chip.dataset.chipIndex)]?.id : null)
        }
      }}
      onPointerLeave={event => { setHoverId(null); onPointerLeave(event) }} onFocusCapture={rememberFocus}
      onBlurCapture={event => {
        setFocusId(null)
        const node = event.target
        // A detached node may blur during the layout swap itself.
        queueMicrotask(() => { if (focused.current?.node === node && document.activeElement !== node) focused.current = null })
      }}>
      {body}
      <div ref={measureRef} className="tdx-measure" aria-hidden="true" inert>
        {[...candidates, MIN_PROBE].map((item, index) => (
          // A failed copy still leaves one (empty) child, so the measurement count stays aligned.
          <ErrorBoundary key={item.id} label={`suggestion ${item.id} (measure)`} resetKey={item.title} fallback={<span className="tdx-item tdx-chip" data-failed="true" />}>
          <SuggestionItem
            item={item}
            index={index}
            variant="chip"
            measuring
            t={env.t}
            localeId={env.localeId}
            hoverCapable={env.hoverCapable}
            Portal={null}
            openSession={env.openSession}
            onUse={noop}
            onDismiss={noop}
          />
          </ErrorBoundary>
        ))}
        <MoreButton count={toggleCount} tabIndex={-1} />
      </div>
    </div>
  )
}
