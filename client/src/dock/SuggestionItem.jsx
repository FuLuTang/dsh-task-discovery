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

import { forwardRef, useCallback, useRef } from 'react'
import { CloseGlyph, Icon } from '../ui/Icon.jsx'
import { FloatingCard } from '../ui/FloatingCard.jsx'
import { useHoverCard } from '../ui/useHoverCard.js'
import { ItemDetails } from './ItemDetails.jsx'
import { ErrorBoundary } from '../ui/ErrorBoundary.jsx'
import { plainTitle } from './inline-links.js'
import { RichTitle } from './RichTitle.jsx'

export const SuggestionItem = forwardRef(function SuggestionItem(props, mainRef) {
  const {
    item, index, variant, t, localeId, hoverCapable, Portal, onUse, onDismiss, onExpand, onLongPress, width,
    openSession, onSessionFail,
    measuring = false, leaving = false, phase,
  } = props
  const card = useHoverCard({
    hoverCapable,
    disabled: measuring || leaving,
    onLongPress: onLongPress ? () => onLongPress(index) : undefined,
  })
  const plain = plainTitle(item.title)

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
      onFocus={(event) => {
        anchorProps.onFocus?.(event)
        if (expand) onExpand(index, event)
      }}
      onBlur={(event) => {
        anchorProps.onBlur?.(event)
        if (expand && !event.currentTarget.contains(event.relatedTarget)) onExpand(null)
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
          <RichTitle title={item.title} t={t} tabIndex={measuring || leaving ? -1 : undefined} openSession={openSession} onSessionFail={onSessionFail} />
        </span>
      </div>
      <button
        type="button"
        className="tdx-icon-btn tdx-item-action tdx-dismiss"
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
            <ItemDetails item={item} t={t} localeId={localeId} openSession={openSession} onSessionFail={onSessionFail} />
          </ErrorBoundary>
        </FloatingCard>
      ) : null}
    </div>
  )
})
