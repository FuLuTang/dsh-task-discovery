// Basic controls for the management page, styled with --dsw-alias-* tokens only.
// Behavior follows the host primitives (Switch: role="switch" + aria-checked; Button: native button).

import { forwardRef } from 'react'
import { ChevronGlyph, Icon } from '../../ui/Icon.jsx'

export function Switch({ checked, onChange, disabled, label, labelledBy, describedBy }) {
  return (
    <button
      type="button"
      role="switch"
      className="tda-switch"
      aria-checked={checked ? 'true' : 'false'}
      aria-label={label}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="tda-switch-thumb" />
    </button>
  )
}

export const Button = forwardRef(function Button({ variant = 'default', size = 'md', className, children, ...rest }, ref) {
  const cls = ['tda-btn', `tda-btn-${variant}`, `tda-btn-${size}`, className].filter(Boolean).join(' ')
  return <button ref={ref} type="button" className={cls} {...rest}>{children}</button>
})

export const IconButton = forwardRef(function IconButton({ label, icon, children, className = '', ...rest }, ref) {
  return <Button ref={ref} size="sm" className={`tda-icon-btn ${className}`} aria-label={label} title={label} {...rest}>
    {children ?? <Icon name={icon} size={16} />}
  </Button>
})

export function ValueChip({ children, className = '', ...rest }) {
  return <span className={`tda-value-chip ${className}`} {...rest}>{children}</span>
}

export function DisclosureButton({ open, children, ...rest }) {
  return <Button size="sm" aria-expanded={open} {...rest}>
    <ChevronGlyph className="tda-section-chevron" size={14} />{children}
  </Button>
}

/**
 * Native <select> with host-like chrome. Native keeps keyboard, screen reader and mobile
 * pickers working without a custom listbox.
 * @param {{value:string, onChange:(v:string)=>void, options:{value:string,label:string,disabled?:boolean}[]}} props
 */
export function Select({ value, onChange, options, disabled, id, label, labelledBy, describedBy, className }) {
  return (
    <span className={className ? `tda-select ${className}` : 'tda-select'}>
      <select
        id={id}
        value={value}
        disabled={disabled}
        aria-label={label}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        onChange={event => onChange(event.target.value)}
      >
        {options.map(option => (
          <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>
        ))}
      </select>
      <ChevronGlyph className="tda-select-chevron" />
    </span>
  )
}

export function Tag({ tone = 'neutral', children, title }) {
  return <span className={`tda-tag tda-tag-${tone}`} title={title}>{children}</span>
}

/** Inline save feedback next to a control. Announced politely to screen readers. */
export function SaveState({ state, t, errorText }) {
  let text = ''
  if (state.phase === 'saving') text = t('common.saving')
  else if (state.phase === 'saved') text = t('common.saved')
  else if (state.phase === 'error') text = t('common.saveFailed', { message: errorText(state.error, t) })
  return (
    <span className="tda-save" data-phase={state.phase} role="status" aria-live="polite">
      {text}
    </span>
  )
}
