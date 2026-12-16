// Page structure: collapsible sections, labelled rows, async states.

import { useEffect, useId, useRef, useState } from 'react'
import { ChevronGlyph, InfoGlyph } from '../../ui/Icon.jsx'
import { Button } from './basic.jsx'

/**
 * Collapsible section in the plugin page's rhythm (14px/500 title, hairline rows).
 * Content mounts only while open, so closed sections do not fetch.
 * `reveal`: a counter; each increment opens the section, scrolls to it and focuses its heading.
 */
export function Section({ title, description, count, defaultOpen = true, open: forcedOpen, actions, children, highlight = false, reveal = 0 }) {
  const [openState, setOpen] = useState(defaultOpen)
  const open = forcedOpen ?? openState
  const bodyId = useId()
  const rootRef = useRef(null)
  const toggleRef = useRef(null)
  useEffect(() => {
    if (!reveal) return
    setOpen(true)
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    rootRef.current?.scrollIntoView?.({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
    toggleRef.current?.focus({ preventScroll: true })
  }, [reveal])
  return (
    <section ref={rootRef} className="tda-section" data-open={open ? 'true' : 'false'} data-highlight={highlight ? 'true' : undefined}>
      <div className="tda-section-head">
        <h4 className="tda-section-title">
          <button
            ref={toggleRef}
            type="button"
            className="tda-section-toggle"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => setOpen(!open)}
          >
            <ChevronGlyph className="tda-section-chevron" size={12} />
            <span>{title}</span>
            {count === undefined || count === null ? null : <span className="tda-section-count">{count}</span>}
          </button>
        </h4>
        {open && actions ? <div className="tda-section-actions">{actions}</div> : null}
      </div>
      {open ? (
        <div id={bodyId} className="tda-section-body">
          {description ? <p className="tda-section-desc">{description}</p> : null}
          {children}
        </div>
      ) : null}
    </section>
  )
}

/**
 * A labelled setting row: label + description on the start side, control on the end side.
 * `render(ids)` receives the ids to wire aria-labelledby / aria-describedby.
 */
export function FieldRow({ label, description, details, detailsLabel, render, aside, stacked = false }) {
  const labelId = useId()
  const descId = useId()
  const detailsId = useId()
  const [open, setOpen] = useState(false)
  return (
    <div className="tda-row" data-stacked={stacked ? 'true' : undefined}>
      <div className="tda-row-text">
        {/* The ⓘ of folded details sits on the label's line (0.3 review, round 2). */}
        <span className="tda-row-label-line">
          <span id={labelId} className="tda-row-label">{label}</span>
          {details ? (
            <button type="button" className="tda-info-toggle" aria-expanded={open} aria-controls={detailsId} aria-label={detailsLabel ?? 'More'} title={detailsLabel} onClick={() => setOpen(v => !v)}><InfoGlyph size={14} /></button>
          ) : null}
        </span>
        {description ? <span id={descId} className="tda-row-desc">{description}</span> : null}
        {details && open ? <span id={detailsId} className="tda-row-details">{details}</span> : null}
      </div>
      <div className="tda-row-control">
        {render({ labelId, descId: description ? descId : undefined })}
        {aside}
      </div>
    </div>
  )
}

/**
 * Loading / error / empty / content for one resource.
 * @param {{resource: {status:string, data:any, error:any, reload:()=>void}, isEmpty?:(data:any)=>boolean,
 *   empty?: any, t: Function, errorText: Function, children: (data:any) => any}} props
 */
export function AsyncBlock({ resource, isEmpty, empty, t, errorText, children }) {
  if (resource.status === 'idle' || (resource.status === 'loading' && resource.data === null)) {
    return <p className="tda-state" role="status">{t('common.loading')}</p>
  }
  if (resource.status === 'error' && resource.data === null) {
    return (
      <div className="tda-state tda-state-error" role="alert">
        <span>{t('common.loadFailed', { message: errorText(resource.error, t) })}</span>
        <Button size="sm" onClick={resource.reload}>{t('common.retry')}</Button>
      </div>
    )
  }
  if (isEmpty && isEmpty(resource.data)) return <p className="tda-state">{empty}</p>
  return children(resource.data)
}

/**
 * A short "More" link that expands secondary details in place (the page keeps one line per
 * setting by default).
 * @param {{label?: string, children: any}} props
 */
export function MoreText({ label = 'More', children }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <span className="tda-more-text">
      {/* ⓘ toggle (0.3 review): the label is its accessible name and tooltip. */}
      <button type="button" className="tda-info-toggle" aria-expanded={open} aria-controls={id} aria-label={label} title={label} onClick={() => setOpen(v => !v)}><InfoGlyph size={14} /></button>
      {open ? <span id={id} className="tda-row-details">{children}</span> : null}
    </span>
  )
}
