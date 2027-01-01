// Small React hooks shared by plugin surfaces. No JSX.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { layoutBox } from './layout-box.js'

/** Media query for devices whose primary pointer can hover precisely (mouse, trackpad). */
export const HOVER_QUERY = '(hover: hover) and (pointer: fine)'

/**
 * Whether the primary input can hover. Prefers the DSH standard `useMediaQuery` prop
 * (ui-responsive) and falls back to matchMedia when the prop is absent.
 * @param {((query:string) => boolean)|undefined} useMediaQuery
 */
export function useHoverCapable(useMediaQuery) {
  if (typeof useMediaQuery === 'function') return useMediaQuery(HOVER_QUERY)
  // eslint-disable-next-line react-hooks/rules-of-hooks -- the prop's presence is fixed for an entry's lifetime
  return useMatchMedia(HOVER_QUERY)
}

function useMatchMedia(query) {
  const [matches, setMatches] = useState(() => typeof matchMedia === 'function' && matchMedia(query).matches)
  useEffect(() => {
    if (typeof matchMedia !== 'function') return undefined
    const list = matchMedia(query)
    const update = () => setMatches(list.matches)
    update()
    list.addEventListener('change', update)
    return () => list.removeEventListener('change', update)
  }, [query])
  return matches
}

/**
 * Content-box width of an element, tracked with ResizeObserver.
 * @returns {[(el: Element|null) => void, number]} callback ref and the current width (0 before first layout).
 */
export function useElementWidth() {
  const [width, setWidth] = useState(0)
  const observerRef = useRef(null)
  const ref = useCallback((el) => {
    observerRef.current?.disconnect()
    observerRef.current = null
    if (!el) return
    setWidth(layoutBox(el).contentWidth)
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1]
      const next = entry.contentBoxSize?.[0]?.inlineSize ?? entry.contentRect.width
      setWidth(prev => (Math.abs(prev - next) < 0.5 ? prev : next))
    })
    observer.observe(el)
    observerRef.current = observer
  }, [])
  useEffect(() => () => observerRef.current?.disconnect(), [])
  return [ref, width]
}

/** useLayoutEffect that tolerates non-DOM environments. */
export const useIsoLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect

/**
 * Latest-value ref, for event handlers that must not re-subscribe on every render.
 */
export function useLatest(value) {
  const ref = useRef(value)
  ref.current = value
  return ref
}
