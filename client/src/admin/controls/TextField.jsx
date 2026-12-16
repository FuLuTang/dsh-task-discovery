// Text input that saves on blur or Enter, and never lets a background refresh overwrite
// what the user is typing: while focused (or holding an invalid draft) it shows its own draft;
// otherwise it shows the latest server value.

import { useEffect, useId, useRef, useState } from 'react'

/**
 * @param {object} props
 * @param {string} props.value - server value, already formatted as text.
 * @param {(text:string) => ({ok:true, value:any} | {ok:false, message:string})} [props.parse]
 * @param {(value:any) => Promise<unknown>|void} props.onCommit
 * @param {boolean} [props.multiline]
 * @param {number} [props.rows]
 * @param {boolean} [props.autoGrow] - multiline: height follows the text (CSS field-sizing;
 *   browsers without it keep `rows`).
 */
export function TextField({
  value, parse, onCommit, multiline = false, rows = 3, disabled, placeholder, label, labelledBy, describedBy,
  className, inputMode, monospace = false, width, autoGrow = false,
}) {
  const [draft, setDraft] = useState(null)
  const [error, setError] = useState(null)
  const [focused, setFocused] = useState(false)
  const committing = useRef(false)
  const errorId = useId()

  // A new server value while idle supersedes any stale draft.
  useEffect(() => {
    if (!focused && error === null && !committing.current) setDraft(null)
  }, [value, focused, error])

  const shown = draft ?? value

  const commit = async () => {
    if (draft === null || draft === value) {
      setDraft(null)
      setError(null)
      return
    }
    const parsed = parse ? parse(draft) : { ok: true, value: draft }
    if (!parsed.ok) {
      setError(parsed.message)
      return
    }
    setError(null)
    committing.current = true
    try {
      await onCommit(parsed.value)
    } catch {
      // The caller reports the failure; drop the draft so the restored server value shows.
    } finally {
      committing.current = false
      setDraft(null)
    }
  }

  const common = {
    className: ['tda-input', monospace && 'tda-mono', autoGrow && multiline && 'tda-autogrow', className].filter(Boolean).join(' '),
    value: shown,
    disabled,
    placeholder,
    'aria-label': label,
    'aria-labelledby': labelledBy,
    'aria-describedby': [describedBy, error ? errorId : null].filter(Boolean).join(' ') || undefined,
    'aria-invalid': error ? 'true' : undefined,
    style: width ? { width } : undefined,
    onFocus: () => setFocused(true),
    onBlur: () => { setFocused(false); void commit() },
    onChange: (event) => {
      setDraft(event.target.value)
      if (error) setError(null)
    },
    onKeyDown: (event) => {
      if (event.key === 'Escape' && draft !== null) {
        event.preventDefault()
        event.stopPropagation()
        setDraft(null)
        setError(null)
      } else if (event.key === 'Enter' && (!multiline || event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
        event.preventDefault()
        void commit()
      }
    },
  }

  return (
    <span className="tda-field-wrap">
      {multiline ? <textarea rows={rows} {...common} /> : <input type="text" inputMode={inputMode} {...common} />}
      {error ? <span id={errorId} className="tda-field-error">{error}</span> : null}
    </span>
  )
}
