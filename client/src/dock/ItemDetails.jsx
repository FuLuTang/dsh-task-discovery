// Body of the detail card (hover or long press), 0.3 look: the title only when the row does not
// show it whole (showTitle); the explanation in a fixed-height area whose overflow fades out at
// the bottom (no scrollbar); the action buttons; one meta line (kind · scope · source · date)
// with "Not interested" on the right.

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { formatShortDate } from '../i18n/index.js'
import { ThumbsDownGlyph } from '../ui/Icon.jsx'
import { ItemTip, TIP_DELAY_MS } from './ItemTip.jsx'
import { notInterestedHintDue } from './tips.js'
import { RichTitle } from './RichTitle.jsx'
import { moreBelow, plainTitle, promptOverflows } from './inline-links.js'
import { itemChannelName } from '../i18n/channel-name.js'
import { actionLabel, detailParagraphs, itemKind } from './tips.js'

export function ItemDetails({ item, showTitle = true, t, localeId, openSession, onSessionFail, onNotInterested, onUseIn, Portal, byTouch = false }) {
  const date = formatShortDate(item.verifiedAt, localeId)
  // A pushed item (CONTRACT §19) names the workspace it comes from.
  const homeName = item.scope === 'other' ? item.home.name ?? t('card.otherWorkspace') : null
  const promptRef = useRef(null)
  const [overflow, setOverflow] = useState(false)
  const [more, setMore] = useState(false)
  // "Not interested" is an icon only: its name shows as a tip on hover / keyboard focus, and once
  // as text beside it the first time a long press opens a card (touch has no hover).
  const niRef = useRef(null)
  const [niTip, setNiTip] = useState(false)
  const tipTimer = useRef(null)
  const showTip = (on) => {
    clearTimeout(tipTimer.current)
    if (on) tipTimer.current = setTimeout(() => setNiTip(true), TIP_DELAY_MS)
    else setNiTip(false)
  }
  useEffect(() => () => clearTimeout(tipTimer.current), [])
  const [hint, setHint] = useState(false)
  useEffect(() => {
    if (!byTouch || !notInterestedHintDue(globalThis.localStorage)) return undefined
    setHint(true)
    const timer = setTimeout(() => setHint(false), 2500)
    return () => clearTimeout(timer)
  }, [byTouch])
  // Recomputed whenever the prompt box or its text changes size (card re-placed or clamped by
  // the viewport, fonts loaded, locale switch), not only when the prompt string changes.
  useLayoutEffect(() => {
    const el = promptRef.current
    if (!el) return undefined
    const measure = () => { setOverflow(promptOverflows(el)); setMore(moreBelow(el)) }
    measure()
    if (typeof ResizeObserver !== 'function') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    if (el.firstElementChild) observer.observe(el.firstElementChild)
    return () => observer.disconnect()
  }, [item.detail])
  const action = actionLabel(item)
  const kind = itemKind(item)
  // Buttons: an item with its own action label gets one primary button (same as clicking the
  // row: the prompt goes in the composer, nothing is sent); a pushed item's primary button goes to
  // its own workspace and a second one keeps it in this conversation.
  const primary = item.scope === 'other'
    ? (action ? t('card.other.doIn', { action, name: homeName }) : t('card.other.goTo', { name: homeName }))
    : action
  return (
    <div className="tdx-card-inner" role="region" aria-label={t('card.region')} data-kind={kind}>
      {showTitle ? (
        <div className="tdx-card-head">
          <RichTitle title={item.title} t={t} className="tdx-card-title" hideText={false} openSession={openSession} onSessionFail={onSessionFail} />
        </div>
      ) : null}
      <div
        ref={promptRef}
        className="tdx-card-prompt"
        data-overflow={overflow ? 'true' : undefined}
        data-more={more ? 'true' : undefined}
        onScroll={event => setMore(moreBelow(event.currentTarget))}
        tabIndex={overflow ? 0 : undefined}
        aria-label={t('card.prompt')}
      >
        <div className="tdx-card-prompt-text">
          {detailParagraphs(item.detail).map((text, index) => <p key={index}>{text}</p>)}
        </div>
      </div>
      {primary ? (
        <div className="tdx-card-actions">
          <button type="button" className="tdx-card-btn" data-primary="true" onClick={() => onUseIn(undefined)}>{primary}</button>
          {item.scope === 'other'
            ? <button type="button" className="tdx-card-btn" onClick={() => onUseIn('here')}>{t('card.other.here')}</button>
            : null}
        </div>
      ) : null}
      {/* One line: kind · scope · source · date (the source gives way with an ellipsis; the full
          text stays in the DOM for screen readers), "Not interested" on the right. */}
      <div className="tdx-card-foot">
        <span className="tdx-card-meta">
          {kind === 'discovery' ? <span className="tdx-card-kind">{t('card.kind.discovery')}</span> : null}
          {/* Only a pushed item names where it comes from; this workspace / global say nothing. */}
          {item.scope === 'other' ? <span className="tdx-card-scope" data-scope="other">{t('card.scope.other', { name: homeName })}</span> : null}
          {item.channelName ? <span className="tdx-card-source">{itemChannelName(item.channelName, t)}</span> : null}
          {date ? <span className="tdx-card-date">{t('card.checked', { date })}</span> : null}
        </span>
        {onNotInterested ? (
          <button
            ref={niRef}
            type="button"
            className="tdx-not-interested"
            data-hint={hint ? 'true' : undefined}
            onClick={onNotInterested}
            onPointerEnter={(event) => { if (event.pointerType !== 'touch') showTip(true) }}
            onPointerLeave={() => showTip(false)}
            onFocus={(event) => { let v = true; try { v = event.currentTarget.matches(':focus-visible') } catch {} if (v) showTip(true) }}
            onBlur={() => showTip(false)}
            aria-label={t('card.notInterestedLabel', { title: plainTitle(item.title) })}
          >
            {hint ? <span className="tdx-not-interested-hint" aria-hidden="true">{t('card.notInterested')}</span> : null}
            <ThumbsDownGlyph size={14} />
          </button>
        ) : null}
      </div>
      {niTip && niRef.current && Portal ? <ItemTip target={niRef.current} tip={{ kind: 'not-interested', text: t('card.notInterested') }} Portal={Portal} /> : null}
    </div>
  )
}
