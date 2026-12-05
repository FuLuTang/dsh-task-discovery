import { createElement, memo, useEffect, useSyncExternalStore } from 'react'
import { ICONS } from '../icons.generated.js'
import { brandInk, iconCategory, iconStore, pickIcon } from './icon-store.js'

/**
 * Icon for a stored value: a brand logo (brand:<slug>, Simple Icons, brand colour), a Twemoji
 * colour icon (emoji, or a Lucide name the Host maps to one), else a Lucide stroke icon in
 * currentColor. Colour icons load from the Host on first use; until then (or when unavailable)
 * a line icon shows, so there is never a gap. System emoji are never drawn (missing glyphs show
 * as empty boxes).
 * Decorative: hidden from assistive tech.
 * @param {{name?: unknown, fallback?: unknown, size?: number, className?: string, plain?: boolean}} props
 *   `fallback` is tried when `name` resolves to nothing (e.g. the channel icon). `plain`: line icon
 *   only, never a colour icon (tiny inline marks, where colour would be illegible).
 */
export const Icon = memo(function Icon({ name, fallback, size = 16, className, plain = false }) {
  const picked = pickIcon(name, fallback)
  const base = picked.base
  const remote = plain ? null : picked.remote
  const store = iconStore()
  const kind = remote?.kind
  const key = remote?.key
  const color = useSyncExternalStore(store.subscribe, () => (kind ? store.get(kind, key) : null), () => null)
  useEffect(() => { if (kind && color === undefined) void store.request(kind, key) }, [store, kind, key, color])
  const svg = { className, width: size, height: size, 'aria-hidden': 'true', focusable: 'false' }
  if (color && kind === 'brand') {
    const ink = brandInk(color.hex)
    return (
      <svg {...svg} viewBox="0 0 24 24" data-brand={key} style={ink ? undefined : { color: `#${color.hex}` }}>
        <path fill="currentColor" d={color.path} />
      </svg>
    )
  }
  // Twemoji markup comes from the plugin's own committed asset file (assets/color-icons.json).
  if (color) return <svg {...svg} viewBox={color.viewBox || '0 0 36 36'} data-color-icon="" dangerouslySetInnerHTML={{ __html: color.body }} />
  return (
    <svg {...svg} data-icon-cat={plain ? undefined : iconCategory(base.name)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      {ICONS[base.name].map(([tag, attrs], index) => createElement(tag, { key: index, ...attrs }))}
    </svg>
  )
})

/** Lucide thumbs-down (0.468), for "Not interested" only: kept out of the icon set agents pick from. */
export function ThumbsDownGlyph({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M17 14V2" />
      <path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z" />
    </svg>
  )
}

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
