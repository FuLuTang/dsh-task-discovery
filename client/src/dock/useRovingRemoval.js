// Keep keyboard focus somewhere sensible when the focused suggestion disappears.
// After a dismissal the next entry (or the previous one when the last was removed) takes
// focus; when nothing is left, the composer does.

import { useCallback, useEffect, useRef } from 'react'

/**
 * @param {readonly {id:string}[]} items
 * @param {() => void} focusComposer
 * @param {Function} onDismiss
 */
export function useRovingRemoval(items, focusComposer, onDismiss) {
  const nodes = useRef(new Map())
  const pending = useRef(null)
  const callbacks = useRef(new Map())

  const refFor = useCallback((id) => {
    let cb = callbacks.current.get(id)
    if (!cb) {
      cb = (el) => {
        if (el) nodes.current.set(id, el)
        else nodes.current.delete(id)
      }
      callbacks.current.set(id, cb)
    }
    return cb
  }, [])

  const noteRemoval = useCallback((index, remaining) => {
    // Only steer focus when it was inside the dock; a pointer user keeps focus where it was.
    const active = document.activeElement
    const inside = [...nodes.current.values()].some(el => (el.closest('[role="list"]') ?? el.parentElement)?.contains(active))
    if (!inside) {
      pending.current = null
      return
    }
    // With nothing left the dock unmounts before any effect here could run.
    if (remaining === 0) {
      pending.current = null
      focusComposer()
      return
    }
    pending.current = index
  }, [focusComposer])

  useEffect(() => {
    const index = pending.current
    if (index === null) return
    pending.current = null
    if (items.length === 0) {
      focusComposer()
      return
    }
    const target = items[Math.min(index, items.length - 1)]
    nodes.current.get(target.id)?.focus()
  }, [items, focusComposer])

  const dismiss = (item, index, info) => {
    if (onDismiss(item, index, info) === false) return false
    // ReasonRow owns keyboard focus until the user finishes giving feedback.
    if (info?.reason !== 'not-interested') noteRemoval(index, items.length - 1)
    return true
  }
  return { refFor, dismiss }
}
