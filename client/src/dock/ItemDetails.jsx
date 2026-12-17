// Body of the detail card (hover or long press), REVISION-4: the icon and the title as written
// (inline links clickable) on top; the full prompt below in a fixed-height area whose overflow
// fades out at the bottom; a discovery's action button; then source and verification date.

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { formatShortDate } from '../i18n/index.js'
import { Icon, ThumbsDownGlyph } from '../ui/Icon.jsx'
import { ItemTip, TIP_DELAY_MS } from './ItemTip.jsx'
import { discoveryAction, itemKind, notInterestedHintDue } from './tips.js'
import { RichTitle } from './RichTitle.jsx'
import { moreBelow, plainTitle, promptOverflows } from './inline-links.js'
import { itemChannelName } from '../i18n/channel-name.js'
import { titleSessionLinks } from './other-workspace.js'

export function ItemDetails({ item, t, localeId, openSession, onSessionFail, onNotInterested, onUseIn, Portal, byTouch = false }) {
  const date = formatShortDate(item.verifiedAt, localeId)
  const kind = itemKind(item)
  const action = discoveryAction(item)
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
  return (
    <div className="tdx-card-inner" role="region" aria-label={t('card.region')}>
      <div className="tdx-card-head">
        <Icon name={item.icon} fallback={item.channelIcon} size={20} className="tdx-card-icon" />
        <RichTitle title={item.title} t={t} className="tdx-card-title" hideText={false} openSession={openSession} onSessionFail={onSessionFail} />
      </div>
      <div
        ref={promptRef}
        className="tdx-card-prompt"
        data-overflow={overflow ? 'true' : undefined}
        data-more={more ? 'true' : undefined}
        onScroll={event => setMore(moreBelow(event.currentTarget))}
        tabIndex={overflow ? 0 : undefined}
        aria-label={t('card.prompt')}
      >
        <div className="tdx-card-prompt-text">{item.detail}</div>
      </div>
      {/* A discovery with an action label (0.3): one button doing what a click on the item does
          (the prompt goes in the composer, nothing is sent). */}
      {action && item.scope !== 'other' ? (
        <div className="tdx-card-actions">
          <button type="button" className="tdx-card-btn" onClick={() => onUseIn(undefined)}>{action}</button>
        </div>
      ) : null}
      {/* Pushed item: a plain click opens a new conversation in its workspace; these buttons put
          the prompt in this conversation or in a conversation linked in the title instead. */}
      {item.scope === 'other' ? (
        <div className="tdx-card-other">
          {/* A discovery's own button says what a click does, so the note is left out and the
              button joins this row (it goes where a plain click goes: the home workspace). */}
          {action ? null : <div className="tdx-card-other-note">{t('card.other.note', { name: homeName })}</div>}
          <div className="tdx-card-other-actions">
            {action ? <button type="button" className="tdx-card-btn" onClick={() => onUseIn(undefined)}>{action}</button> : null}
            <button type="button" className="tdx-card-btn" onClick={() => onUseIn('here')}>{t('card.other.here')}</button>
            {titleSessionLinks(item.title).map(link => (
              <button key={link.sessionId} type="button" className="tdx-card-btn" onClick={() => onUseIn({ sessionId: link.sessionId })}>
                {t('card.other.open', { title: link.text })}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {/* One line: [scope] source · date on the left (a long source name is cut with an ellipsis;
          the full text stays in the DOM for screen readers), "Not interested" centred on the right. */}
      <div className="tdx-card-foot">
        {item.scope ? <span className="tdx-card-scope" data-scope={item.scope}>{t(`card.scope.${item.scope}`, { name: homeName })}</span> : null}
        <span className="tdx-card-meta">
          {kind === 'discovery' ? <span className="tdx-card-kind">{t('card.kind.discovery')}</span> : null}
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
