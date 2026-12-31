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

import { forwardRef, useCallback, useEffect, useRef, useState } from 'react'
import { CloseGlyph, Icon } from '../ui/Icon.jsx'
import { FloatingCard } from '../ui/FloatingCard.jsx'
import { useHoverCard } from '../ui/useHoverCard.js'
import { ItemDetails } from './ItemDetails.jsx'
import { ErrorBoundary } from '../ui/ErrorBoundary.jsx'
import { plainTitle } from './inline-links.js'
import { RichTitle } from './RichTitle.jsx'
import { tipFor } from './tips.js'
import { ItemTip, TIP_DELAY_MS } from './ItemTip.jsx'
import { watchOfferShown } from './offer-visibility.js'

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
    disabled: measuring || leaving,
    onLongPress: () => { setByTouch(true); onLongPress?.(index) },
  })
  useEffect(() => { if (!card.open) setByTouch(false) }, [card.open])
  const plain = plainTitle(item.title)

  // The link or × under the pointer / keyboard focus: it shows its own tip, the card stays shut.
  const [tipTarget, setTipTarget] = useState(null)
  const [tipShown, setTipShown] = useState(null)
  const active = !measuring && !leaving
  useEffect(() => active ? item.observations?.watch(card.anchorRef.current, item.id) : undefined,
    [active, item.observations, item.id, card.anchorRef])
  useEffect(() => {
    if (active && card.open) return item.observations?.detail(card.cardRef.current, card.anchorRef.current, item.id)
  }, [active, item.observations, item.id, card.open, card.cardRef, card.anchorRef])
  useEffect(() => watchOfferShown(card.anchorRef.current, item.offerId, measuring, leaving),
    [measuring, leaving, item.offerId, card.anchorRef])
  const pickTip = (event) => {
    const el = event.target?.closest?.('[data-tip]')
    setTipTarget(active && el && event.currentTarget.contains(el) ? el : null)
  }
  useEffect(() => {
    card.suppress(!!tipTarget)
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
    // The row may unmount immediately (last chip); let the cross finish independently.
    const button = event.currentTarget
    if (button.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const { left, top, width, height } = button.getBoundingClientRect()
      const cross = document.createElement('span')
      cross.className = 'tdx-cross-exit'
      cross.setAttribute('aria-hidden', 'true')
      cross.textContent = '×'
      Object.assign(cross.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` })
      document.body.append(cross)
      const exit = cross.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.3) rotate(25deg)', offset: 0.3 },
        { opacity: 0, transform: 'scale(.35) rotate(90deg)' }], { duration: 230, easing: 'ease-out' })
      exit.onfinish = exit.oncancel = () => cross.remove()
    }
    card.close()
  }, [card, item, index, onDismiss])

  // "Not interested" in the detail card: removed like ×, and the Host is told why.
  const handleNotInterested = useCallback(event => {
    const rect = card.cardRef.current?.getBoundingClientRect()
    if (onDismiss(item, index, { pointerType: null, reason: 'not-interested', rect, keyboard: event.detail === 0 }) === false) return
    card.close()
  }, [card, item, index, onDismiss])

  // Buttons of a pushed item's detail card (CONTRACT §19): 'here' or a title conversation link.
  const handleUseIn = useCallback((target) => {
    if (onUse(item, index, { pointerType: null, target }) === false) return
    card.close()
  }, [card, item, index, onUse])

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
          aria-label={item.offerId ? `${t('banner.openMain')}: ${plain}` : t(item.projectStar ? 'dock.openLink' : 'dock.use', { title: plain })}
          aria-describedby={measuring ? undefined : card.describedBy}
        />
        <span className="tdx-item-face">
          <Icon name={item.icon} fallback={item.channelIcon} size={variant === 'chip' ? 16 : 20} className="tdx-item-icon" />
          <RichTitle title={item.title} t={t} tabIndex={measuring || leaving ? -1 : undefined} openSession={openSession} onSessionFail={onSessionFail}
            onLinkClick={active ? () => item.observations?.linkClick(item.id) : undefined} />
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
          point={variant === 'stack' ? card.openPoint : null}
        >
          <ErrorBoundary label="detail card" resetKey={item.id}>
            <ItemDetails item={item} t={t} localeId={localeId} openSession={openSession} onSessionFail={onSessionFail} onNotInterested={handleNotInterested} onUseIn={handleUseIn} Portal={Portal} byTouch={byTouch} />
          </ErrorBoundary>
        </FloatingCard>
      ) : null}
      {tip && !card.open ? <ItemTip target={tipShown} tip={tip} Portal={Portal} /> : null}
    </div>
  )
})
