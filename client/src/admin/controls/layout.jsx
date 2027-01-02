// Page structure: collapsible sections, labelled rows, async states.

import { useEffect, useId, useRef, useState } from 'react'
import { ChevronGlyph } from '../../ui/Icon.jsx'
import { prefersReducedMotion } from '../../ui/motion.js'
import { Button, DisclosureButton, ValueChip } from './basic.jsx'

export function Disclosure({ label, children, className = '', ...rest }) {
  return <details className={`tda-details ${className}`} {...rest}>
    <summary className="tda-btn tda-btn-default tda-btn-sm"><ChevronGlyph className="tda-section-chevron" size={14} />{label}</summary>
    {children}
  </details>
}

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
    const reduced = prefersReducedMotion()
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
            <ChevronGlyph className="tda-section-chevron" size={16} />
            <span>{title}</span>
            {count === undefined || count === null ? null : <ValueChip className="tda-section-count">{count}</ValueChip>}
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
  return (
    <div className="tda-row" data-stacked={stacked ? 'true' : undefined}>
      <div className="tda-row-text">
        <span id={labelId} className="tda-row-label">{label}</span>
        {description ? <span id={descId} className="tda-row-desc">{description}</span> : null}
        {details ? <MoreText label={detailsLabel}>{details}</MoreText> : null}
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
    return <div className="tda-skeleton" role="status"><span>{t('common.loading')}</span><i aria-hidden="true" /></div>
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
      <DisclosureButton className="tda-more-toggle" open={open} aria-controls={id} onClick={() => setOpen(v => !v)}>{label}</DisclosureButton>
      {open ? <span id={id} className="tda-row-details">{children}</span> : null}
    </span>
  )
}
