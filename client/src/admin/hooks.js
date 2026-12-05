// Data and save-state hooks for the management page. No JSX.

import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Load a resource, keep it while refreshing, and refetch silently when `rev` changes.
 * @param {() => Promise<any>} load
 * @param {{enabled?: boolean, rev?: number, deps?: unknown[]}} [options]
 *   `deps` restart the load from scratch (e.g. a search query or page).
 * @returns {{status:'idle'|'loading'|'ready'|'error', data:any, error:any, reload:() => void, setData:(fn:any)=>void}}
 */
export function useResource(load, { enabled = true, rev = 0, deps = [] } = {}) {
  const [state, setState] = useState({ status: 'idle', data: null, error: null })
  const seq = useRef(0)
  const loadRef = useRef(load)
  loadRef.current = load

  const run = useCallback((silent) => {
    const mine = ++seq.current
    setState(prev => (silent && prev.data !== null ? prev : { status: 'loading', data: silent ? prev.data : null, error: null }))
    loadRef.current().then(
      (data) => { if (seq.current === mine) setState({ status: 'ready', data, error: null }) },
      (error) => {
        if (seq.current !== mine) return
        // A failed silent refresh keeps the last good data on screen.
        setState(prev => (silent && prev.data !== null ? prev : { status: 'error', data: null, error }))
      },
    )
  }, [])

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (enabled) run(false) }, [enabled, run, ...deps])

  const lastRev = useRef(rev)
  useEffect(() => {
    if (rev === lastRev.current) return
    lastRev.current = rev
    if (enabled) run(true)
  }, [rev, enabled, run])

  useEffect(() => () => { seq.current += 1 }, [])

  const setData = useCallback((fn) => {
    setState(prev => ({ ...prev, status: 'ready', data: typeof fn === 'function' ? fn(prev.data) : fn }))
  }, [])

  return { ...state, reload: useCallback(() => run(true), [run]), setData }
}

/**
 * Save feedback for one control: idle → saving → saved (fades) | error.
 * `run(task)` resolves to true on success; on failure it keeps the error for display.
 */
export function useSaveState() {
  const [state, setState] = useState({ phase: 'idle', error: null })
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  const run = useCallback(async (task) => {
    clearTimeout(timer.current)
    setState({ phase: 'saving', error: null })
    try {
      await task()
      setState({ phase: 'saved', error: null })
      timer.current = setTimeout(() => setState({ phase: 'idle', error: null }), 1800)
      return true
    } catch (error) {
      setState({ phase: 'error', error })
      return false
    }
  }, [])
  return [state, run]
}

/** A value that follows `value` after `delay` ms of quiet (for search boxes). */
export function useDebounced(value, delay) {
  const [current, setCurrent] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setCurrent(value), delay)
    return () => clearTimeout(t)
  }, [value, delay])
  return current
}

/** Ticking clock for relative times; re-renders every `interval` ms. */
export function useNow(interval = 30_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), interval)
    return () => clearInterval(t)
  }, [interval])
  return now
}

/** Human message for an ApiError or anything thrown. */
export function errorText(error, t) {
  if (!error) return ''
  if (error.status === 501) return t('common.notImplemented')
  if (error.code === 'network') return t('common.network')
  return error.message || String(error)
}

/**
 * Flag a value change that did not come from this page (e.g. the model was switched inside a
 * conversation and synced back), for a short "Synced from the conversation" note.
 * Call expect(keys) before an own write with the new value and the value a rollback would restore.
 * @param {string} valueKey
 * @returns {[boolean, (keys:string[]) => void]}
 */
export function useExternalChange(valueKey, durationMs = 4000) {
  const previous = useRef(valueKey)
  const own = useRef(new Set())
  const [flash, setFlash] = useState(false)
  useEffect(() => {
    if (previous.current === valueKey) return undefined
    previous.current = valueKey
    if (own.current.has(valueKey)) return undefined
    setFlash(true)
    const timer = setTimeout(() => setFlash(false), durationMs)
    return () => clearTimeout(timer)
  }, [valueKey, durationMs])
  const expect = useCallback((keys) => {
    own.current = new Set(keys)
    // Expectations are short-lived: a later external change must still flash.
    setTimeout(() => { own.current = new Set() }, 10_000)
  }, [])
  return [flash, expect]
}
