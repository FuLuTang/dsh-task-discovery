import { createElement, memo, useEffect, useState, useSyncExternalStore } from 'react'
import { ICONS } from '../icons.generated.js'
import { brandInk, iconStore } from './icon-store.js'
import { monoIcon } from './icon-name.js'
import { REMOTE_BRANDS, noteFailure, recentlyFailed, remoteBrand, remoteIconsFlag } from './remote-brands.js'

/**
 * Icon for a stored value, in one monochrome line style (0.3 review): a Lucide stroke icon in
 * currentColor — the value itself, an emoji mapped to its line icon (ui/icon-name.js monoIcon),
 * or the default. Brand logos (brand:<slug>) are kept, drawn inside a tile of the same size so
 * every icon occupies the same box. Colour emoji (Twemoji) and system emoji are never drawn.
 * Decorative: hidden from assistive tech.
 * @param {{name?: unknown, fallback?: unknown, size?: number, className?: string, plain?: boolean}} props
 *   `fallback` is tried when `name` resolves to nothing (e.g. the channel icon). `plain`: line icon
 *   only, never a brand logo (tiny inline marks).
 */
export const Icon = memo(function Icon({ name, fallback, size = 16, className, plain = false }) {
  const picked = monoIcon(name, fallback)
  const brand = !plain && picked.kind === 'brand' ? picked.key : null
  const store = iconStore()
  // Brands we know the plugin does not ship skip the Host and go straight to the tile / theSVG.
  const missingBrand = brand !== null && Object.hasOwn(REMOTE_BRANDS, brand)
  const ask = brand !== null && !missingBrand
  const color = useSyncExternalStore(store.subscribe, () => (ask ? store.get('brand', brand) : null), () => null)
  useEffect(() => { if (ask && color === undefined) void store.request('brand', brand) }, [store, ask, brand, color])
  if (brand !== null && (missingBrand || color === null)) return <RemoteBrand name={brand} size={size} className={className} />
  const svg = { width: size, height: size, 'aria-hidden': 'true', focusable: 'false' }
  if (brand !== null && color) {
    const ink = brandInk(color.hex)
    const inner = Math.round(size * 0.72)
    const cls = className ? `tdx-icon-tile ${className}` : 'tdx-icon-tile'
    return (
      <span className={cls} aria-hidden="true" style={{ width: size, height: size }}>
        <svg width={inner} height={inner} aria-hidden="true" focusable="false" viewBox="0 0 24 24" data-brand={brand} style={ink ? undefined : { color: `#${color.hex}` }}>
          <path fill="currentColor" d={color.path} />
        </svg>
      </span>
    )
  }
  const line = picked.kind === 'brand' ? picked.line : picked.name
  return (
    <svg {...svg} className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      {ICONS[line].map(([tag, attrs], index) => createElement(tag, { key: index, ...attrs }))}
    </svg>
  )
})

/**
 * A brand the plugin does not ship: a coloured tile with the first letter at once, replaced by the
 * theSVG logo once it has loaded (an <img>: an SVG there runs no script and reaches nothing, and
 * no markup is inserted). Off switch, an unknown slug or a recent failure: the tile stays.
 */
function RemoteBrand({ name, size, className }) {
  const allowed = useSyncExternalStore(remoteIconsFlag().subscribe, remoteIconsFlag().getSnapshot, () => false)
  const dark = typeof document !== 'undefined' && document.body?.hasAttribute('data-ds-dark-theme')
  const { url, letter, tone } = remoteBrand(name, { dark })
  const storage = typeof localStorage === 'undefined' ? null : localStorage
  const [state, setState] = useState('loading') // loading | ok | failed
  useEffect(() => { setState('loading') }, [url])
  const tryLogo = allowed && url && state !== 'failed' && !recentlyFailed(storage, url)
  const cls = className ? `tdx-brand-tile ${className}` : 'tdx-brand-tile'
  return (
    <span className={cls} data-tone={tone} data-loaded={tryLogo && state === 'ok' ? 'true' : undefined} aria-hidden="true" style={{ width: size, height: size, fontSize: Math.round(size * 0.58) }}>
      <span className="tdx-brand-letter">{letter}</span>
      {tryLogo ? (
        <img
          src={url}
          alt=""
          width={size}
          height={size}
          referrerPolicy="no-referrer"
          decoding="async"
          onLoad={() => setState('ok')}
          onError={() => { noteFailure(storage, url); setState('failed') }}
        />
      ) : null}
    </span>
  )
}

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

/** Lucide trash-2 (0.468), for the channel card's delete button. */
export function TrashGlyph({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M3 6h18" />
      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </svg>
  )
}

/** Lucide info (0.468): ⓘ toggles of folded explanations. */
export function InfoGlyph({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="10" />
      <path d="M12 16v-4" />
      <path d="M12 8h.01" />
    </svg>
  )
}
