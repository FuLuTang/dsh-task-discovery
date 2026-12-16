// One suggestion, in either presentation:
//  - 'stack': a row on the new-conversation page (icon, title with inline links, ×).
//  - 'chip':  a compact entry of the single-row strip; its width is set by the strip.
// Both share the hover / long-press detail card and the use / dismiss actions.
//
// Structure (REVISION-4): the body is a fill button stretched under a face layer. The face's
// icon and text let clicks fall through to the button; inline links sit above and stay
// clickable and focusable (a link cannot live inside a <button>). The trailing × carries
// .tdx-item-action so RowStrip can tell "pointer on a button" from "pointer on the body".
// Pointer-driven expansion of chips is decided by RowStrip; this component reports keyboard
// focus through onExpand and touch long presses through onLongPress.

import { forwardRef, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CloseGlyph, Icon } from '../ui/Icon.jsx'
import { FloatingCard, composerBounds } from '../ui/FloatingCard.jsx'
import { STACK_OPEN_DELAY_MS } from '../constants.js'
import { useHoverCard } from '../ui/useHoverCard.js'
import { ItemDetails } from './ItemDetails.jsx'
import { ErrorBoundary } from '../ui/ErrorBoundary.jsx'
import { plainTitle } from './inline-links.js'
import { RichTitle } from './RichTitle.jsx'
import { chipTitle, itemKind, tipFor } from './tips.js'
import { ItemTip, TIP_DELAY_MS } from './ItemTip.jsx'

export const SuggestionItem = forwardRef(function SuggestionItem(props, mainRef) {
  const {
    item, index, variant, t, localeId, hoverCapable, Portal, onUse, onDismiss, onExpand, onLongPress, width,
    openSession, onSessionFail, sessionTitle,
    measuring = false, leaving = false, phase,
  } = props
  // Whether the open card came from a touch long press (the "Not interested" icon then says
  // its name once; touch has no hover tip).
  const [byTouch, setByTouch] = useState(false)
  const card = useHoverCard({
    hoverCapable,
    openDelayMs: variant === 'stack' ? STACK_OPEN_DELAY_MS : undefined,
    disabled: measuring || leaving,
    onLongPress: () => { setByTouch(true); onLongPress?.(index) },
  })
  useEffect(() => { if (!card.open) setByTouch(false) }, [card.open])
  const plain = plainTitle(item.title)

  // The link or × under the pointer / keyboard focus: it shows its own tip, the card stays shut.
  const [tipTarget, setTipTarget] = useState(null)
  const [tipShown, setTipShown] = useState(null)
  const active = !measuring && !leaving
  const pickTip = (event) => {
    const el = event.target?.closest?.('[data-tip]')
    setTipTarget(active && el && event.currentTarget.contains(el) ? el : null)
  }
  useEffect(() => {
    // Only × keeps the card shut; over an inline link the card stays (0.3 review): the link's
    // own tip shows only while no card is open.
    card.suppress(!!tipTarget && tipTarget.dataset?.tip === 'skip')
    if (!tipTarget) { setTipShown(null); return undefined }
    const timer = setTimeout(() => setTipShown(tipTarget), TIP_DELAY_MS)
    return () => clearTimeout(timer)
  }, [tipTarget, card.suppress])
  useEffect(() => { if (!active) setTipTarget(null) }, [active])
  const tip = tipShown && tipShown.isConnected ? tipFor(tipShown, t, sessionTitle) : null

  // The pointer press that precedes a click on the main button (none for keyboard / assistive tech).
  const pressRef = useRef(null)
  const handleUse = useCallback((event) => {
    const press = pressRef.current
    pressRef.current = null
    if (card.consumeLongPress()) return
    const pointerType = press && Date.now() - press.at < 2000 ? press.type : null
    if (onUse(item, index, { pointerType, clientX: pointerType ? event?.clientX : undefined }) === false) return
    card.close()
  }, [card, item, index, onUse])

  // Same guard as the fill button: the pointer press that preceded this click, if any.
  const dismissPressRef = useRef(null)
  const handleDismiss = useCallback((event) => {
    event.stopPropagation()
    const press = dismissPressRef.current
    dismissPressRef.current = null
    const pointerType = press && Date.now() - press.at < 2000 ? press.type : null
    if (onDismiss(item, index, { pointerType }) === false) return
    card.close()
  }, [card, item, index, onDismiss])

  // "Not interested" in the detail card: removed like ×, and the Host is told why.
  const handleNotInterested = useCallback(() => {
    if (onDismiss(item, index, { pointerType: null, reason: 'not-interested' }) === false) return
    card.close()
  }, [card, item, index, onDismiss])

  // Buttons of a pushed item's detail card (CONTRACT §19): 'here' or a title conversation link.
  const handleUseIn = useCallback((target) => {
    if (onUse(item, index, { pointerType: null, target }) === false) return
    card.close()
  }, [card, item, index, onUse])

  // The card repeats the title only when the row does not show it whole: a chip showing its short
  // title, or a title cut by the ellipsis (measured when the card opens).
  const short = variant === 'chip' ? chipTitle(item) : null
  const [titleCut, setTitleCut] = useState(false)
  useLayoutEffect(() => {
    if (!card.open) return
    const el = card.anchorRef.current?.querySelector?.('.tdx-item-title')
    setTitleCut(!!el && el.scrollWidth > el.clientWidth + 1)
  }, [card.open, card.anchorRef])
  // Placement (0.3 review, round 2), always inside the composer card's left / right edges:
  //  - vertical list: right under the hovered row, 4px away;
  //  - single row: above the whole dock (so above the preview bar too), 8px away.
  const placeOptions = useMemo(() => () => {
    const el = card.anchorRef.current
    const bounds = composerBounds(el)
    if (variant === 'stack') return { prefer: 'below', gap: 4, bounds }
    const own = el?.getBoundingClientRect?.()
    const dockTop = el?.closest?.('.tdx-dock')?.getBoundingClientRect?.().top
    const anchor = own && Number.isFinite(dockTop) ? { left: own.left, right: own.right, top: Math.min(dockTop, own.top), bottom: own.bottom } : undefined
    return { anchor, prefer: 'above', gap: 8, bounds }
  }, [card.anchorRef, variant])

  const expand = onExpand && !measuring
  const anchorProps = measuring ? {} : card.anchorProps
  const className = variant === 'chip' ? 'tdx-item tdx-chip' : 'tdx-item tdx-stack-item'

  return (
    <div
      ref={measuring ? undefined : card.anchorRef}
      className={className}
      role={measuring ? undefined : 'listitem'}
      style={width === undefined ? undefined : { width }}
      data-chip-index={variant === 'chip' && !measuring ? index : undefined}
      data-scope={item.scope ?? undefined}
      data-kind={itemKind(item)}
      data-phase={phase}
      {...anchorProps}
      onPointerOver={(event) => { if (event.pointerType !== 'touch') pickTip(event) }}
      onPointerLeave={(event) => {
        anchorProps.onPointerLeave?.(event)
        if (event.pointerType !== 'touch') setTipTarget(null)
      }}
      onFocus={(event) => {
        anchorProps.onFocus?.(event)
        if (expand) onExpand(index, event)
        let visible = true
        try { visible = event.target.matches(':focus-visible') } catch {}
        if (visible) pickTip(event)
      }}
      onBlur={(event) => {
        anchorProps.onBlur?.(event)
        if (expand && !event.currentTarget.contains(event.relatedTarget)) onExpand(null)
        if (!event.currentTarget.contains(event.relatedTarget)) setTipTarget(null)
      }}
    >
      <div className="tdx-item-body">
        <button
          ref={mainRef}
          type="button"
          className="tdx-item-hit"
          onClick={handleUse}
          onPointerDown={(event) => { pressRef.current = { type: event.pointerType || 'mouse', at: Date.now() } }}
          tabIndex={measuring || leaving ? -1 : undefined}
          aria-label={t('dock.use', { title: plain })}
          aria-describedby={measuring ? undefined : card.describedBy}
        />
        <span className="tdx-item-face">
          <Icon name={item.icon} fallback={item.channelIcon} size={variant === 'chip' ? 16 : 20} className="tdx-item-icon" />
          {short
            ? <span className="tdx-item-title" aria-hidden="true">{short}</span>
            : <RichTitle title={item.title} t={t} tabIndex={measuring || leaving ? -1 : undefined} openSession={openSession} onSessionFail={onSessionFail} />}
        </span>
      </div>
      <button
        type="button"
        className="tdx-icon-btn tdx-item-action tdx-dismiss"
        data-tip="skip"
        onClick={handleDismiss}
        onPointerDown={(event) => { dismissPressRef.current = { type: event.pointerType || 'mouse', at: Date.now() } }}
        tabIndex={measuring || leaving ? -1 : undefined}
        aria-label={t('dock.dismiss', { title: plain })}
      >
        <CloseGlyph />
      </button>
      {card.open && !measuring && !leaving ? (
        <FloatingCard
          Portal={Portal}
          anchorRef={card.anchorRef}
          cardRef={card.cardRef}
          cardProps={card.cardProps}
          onClose={card.close}
          className="tdx-card"
          placeOptions={placeOptions}
        >
          <ErrorBoundary label="detail card" resetKey={item.id}>
            <ItemDetails item={item} showTitle={!!short || titleCut} t={t} localeId={localeId} openSession={openSession} onSessionFail={onSessionFail} onNotInterested={handleNotInterested} onUseIn={handleUseIn} Portal={Portal} byTouch={byTouch} />
          </ErrorBoundary>
        </FloatingCard>
      ) : null}
      {tip && !card.open ? <ItemTip target={tipShown} tip={tip} Portal={Portal} /> : null}
    </div>
  )
})
