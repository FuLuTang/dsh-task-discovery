import { createElement, memo } from 'react'
import { ICONS } from '../icons.generated.js'
import { resolveIcon } from './icon-name.js'

/**
 * Icon for a stored value: a Lucide stroke icon in currentColor, or an emoji drawn in the
 * same square box so both align on the text baseline. Decorative: hidden from assistive tech.
 * @param {{name?: unknown, fallback?: unknown, size?: number, className?: string}} props
 *   `fallback` is tried when `name` is neither a known icon nor an emoji (e.g. the channel icon).
 */
export const Icon = memo(function Icon({ name, fallback, size = 16, className }) {
  const icon = resolveIcon(name, fallback)
  if (icon.kind === 'emoji') {
    const cls = className ? `tdx-emoji ${className}` : 'tdx-emoji'
    return (
      <span className={cls} aria-hidden="true" style={{ width: size, height: size, fontSize: Math.round(size * 0.86) }}>
        {icon.text}
      </span>
    )
  }
  const nodes = ICONS[icon.name]
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {nodes.map(([tag, attrs], index) => createElement(tag, { key: index, ...attrs }))}
    </svg>
  )
})

/** Small glyphs not worth a Lucide entry. */
export function CloseGlyph({ size = 12 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" fill="none" />
    </svg>
  )
}

export function ExternalGlyph({ size = 12 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path d="M4.5 2.5h5v5M9.5 2.5 3 9" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  )
}

export function ChevronGlyph({ size = 10, className }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 10 10" aria-hidden="true" focusable="false">
      <path d="M2.5 4 5 6.5 7.5 4" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
