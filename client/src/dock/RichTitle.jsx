// A suggestion title with its inline links. Text is inert (clicks fall through to the row's fill
// button underneath); links sit above it and stay clickable and focusable.

import { useEffect, useRef, useState } from 'react'
import { ExternalGlyph, Icon } from '../ui/Icon.jsx'
import { activateSessionLink, createPendingSet, parseInlineLinks } from './inline-links.js'
import { isLongTouch } from '../ui/long-press.js'
import { LONG_PRESS_MS } from '../constants.js'

/**
 * @param {{title:string, t:Function, className?:string, tabIndex?:number, hideText?:boolean,
 *   openSession?:(id:string)=>boolean, onSessionFail?:()=>void, onLinkClick?:()=>void}} props
 *   openSession / onSessionFail: conversation links (dsh://session/…); without openSession they
 *   render as plain text.
 *   hideText: in rows the plain text is read through the fill button's label, so it is hidden
 *   from assistive tech there; the detail card shows it readable.
 */
export function RichTitle({ title, t, className = 'tdx-item-title', tabIndex, hideText = true, openSession, onSessionFail, onLinkClick }) {
  const segments = parseInlineLinks(title)
  // Conversation links being opened (the list check can take up to ~2.5s): show "Opening…",
  // ignore repeated clicks, and drop the result if this title unmounted meanwhile.
  const [opening, setOpening] = useState(() => new Set())
  // The ref set blocks a second click even before React re-renders with the busy state.
  const pending = useRef(null)
  if (pending.current === null) pending.current = createPendingSet()
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])
  // A touch held on a link is a long press, not a tap: no link preview (CSS touch-callout), no
  // context menu, and the click that may follow does not open it.
  const linkPress = useRef(null)
  const linkGuards = {
    onPointerDown: (event) => {
      const type = event.pointerType || 'mouse'
      // Touch presses bubble so a long press on a link opens the detail card like the rest of
      // the row; mouse presses stay on the link.
      if (type !== 'touch') event.stopPropagation()
      linkPress.current = { type, at: Date.now() }
    },
    onContextMenu: (event) => { if (linkPress.current?.type === 'touch') event.preventDefault() },
  }
  const longTouch = () => {
    const press = linkPress.current
    linkPress.current = null
    return isLongTouch(press, Date.now(), LONG_PRESS_MS)
  }
  const openLink = async (index, sessionId) => {
    if (!pending.current.start(index)) return
    onLinkClick?.()
    setOpening(prev => new Set(prev).add(index))
    await activateSessionLink(
      sessionId,
      id => openSession(id, { stillWanted: () => alive.current }),
      reason => { if (alive.current) onSessionFail?.(reason) },
    )
    pending.current.finish(index)
    if (alive.current) setOpening((prev) => { const next = new Set(prev); next.delete(index); return next })
  }
  return (
    <span className={className}>
      {segments.map((segment, index) => (segment.type === 'session' && openSession
        ? (
          // A native button stays atomic even with display:inline; allow ellipsis inside the label.
          <span
            key={index}
            role="button"
            className="tdx-inline-link"
            data-kind="session"
            data-tip="session"
            data-session-id={segment.sessionId}
            aria-label={t('dock.openSession', { title: segment.text })}
            aria-busy={opening.has(index) ? 'true' : undefined}
            data-opening={opening.has(index) ? 'true' : undefined}
            tabIndex={tabIndex ?? 0}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              event.stopPropagation()
              if (!event.repeat && event.key === 'Enter') event.currentTarget.click()
            }}
            onKeyUp={(event) => {
              if (event.key !== ' ') return
              event.preventDefault()
              event.stopPropagation()
              event.currentTarget.click()
            }}
            onClick={(event) => {
              event.stopPropagation()
              if (longTouch()) return
              void openLink(index, segment.sessionId)
            }}
            {...linkGuards}
          >
            {segment.text}
            {opening.has(index) ? <span className="tdx-link-spinner" aria-hidden="true" /> : <Icon name="message-square" size={10} plain />}
            {opening.has(index) ? <span className="tdx-sr-only" role="status">{t('dock.openingSession')}</span> : null}
          </span>
        )
        : segment.type === 'link'
        ? (
          <a
            key={index}
            className="tdx-inline-link"
            href={segment.url}
            target="_blank"
            rel="noopener noreferrer"
            data-tip="link"
            aria-label={t('dock.openLink', { title: segment.text })}
            tabIndex={tabIndex}
            onClick={(event) => {
              event.stopPropagation()
              if (longTouch()) event.preventDefault()
              else onLinkClick?.()
            }}
            onAuxClick={event => { if (event.button === 1) onLinkClick?.() }}
            {...linkGuards}
          >
            {segment.text}
            <ExternalGlyph size={10} />
          </a>
        )
        : <span key={index} aria-hidden={hideText ? 'true' : undefined}>{segment.text}</span>))}
    </span>
  )
}
