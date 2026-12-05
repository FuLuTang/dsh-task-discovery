// Body of the detail card (hover or long press), REVISION-4: the icon and the title as written
// (inline links clickable) on top; the full prompt below in a fixed-height area whose overflow
// fades out at the bottom; then source and verification date.

import { useLayoutEffect, useRef, useState } from 'react'
import { formatDate } from '../i18n/index.js'
import { CloseGlyph, Icon } from '../ui/Icon.jsx'
import { RichTitle } from './RichTitle.jsx'
import { moreBelow, plainTitle, promptOverflows } from './inline-links.js'
import { itemChannelName } from '../i18n/channel-name.js'

export function ItemDetails({ item, t, localeId, openSession, onSessionFail, onNotInterested }) {
  const date = formatDate(item.verifiedAt, localeId)
  const promptRef = useRef(null)
  const [overflow, setOverflow] = useState(false)
  const [more, setMore] = useState(false)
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
  }, [item.prompt])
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
        <div className="tdx-card-prompt-text">{item.prompt}</div>
      </div>
      {/* Where it came from on the left (scope, source, date); "Not interested" on the right. */}
      <div className="tdx-card-foot">
        <div className="tdx-card-meta">
          {item.scope ? <span className="tdx-card-scope" data-scope={item.scope}>{t(`card.scope.${item.scope}`)}</span> : null}
          {item.channelName ? <span>{t('card.source', { channel: itemChannelName(item.channelName, t) })}</span> : null}
          {date ? <span>{t('card.verified', { date })}</span> : null}
        </div>
        {onNotInterested ? (
          <button type="button" className="tdx-not-interested" onClick={onNotInterested} aria-label={t('card.notInterestedLabel', { title: plainTitle(item.title) })}>
            {t('card.notInterested')}
            <CloseGlyph size={9} />
          </button>
        ) : null}
      </div>
    </div>
  )
}
