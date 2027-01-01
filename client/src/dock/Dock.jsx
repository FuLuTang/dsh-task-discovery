// conversation.input.dock entry: suggestions above the composer.
//
// Props come from three places (see docs/client-notes.md):
//  - DSH standard session-scope props: sessionId, useSession, useInput, inputActions,
//    useDocumentPortal, useMediaQuery.
//  - The registration's `locale` namespace: t.
//  - The registration's `inject` factory: useFeed / useLocaleId / usePreview (from `hooks`) and
//    `actions`.
//
// With "Preview layout" on (browser-local, see preview.js) the dock renders sample items instead
// of the feed, marked "Sample": three at a time from a pool; using one only fills the composer,
// × brings in the next sample (all local, nothing reaches the Host).

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { initialRotation, rotateAfterDismiss, rotationItems, samplePool } from './preview.js'
import { ErrorBoundary } from '../ui/ErrorBoundary.jsx'
import { isUseBlocked } from '../ui/input-guard.js'
import { useHoverCapable } from '../ui/hooks.js'
import { ConfigHint } from './ConfigHint.jsx'
import { RowStrip } from './RowStrip.jsx'
import { StackList } from './StackList.jsx'
import { dockMode, hintBelowItems, isDraftEmpty, sentSince, submissionIds } from './visibility.js'
import { PRESENCE_MS, presenceInitial, presenceSettle, presenceStep } from './presence.js'
import { otherWorkspaceDraft } from './other-workspace.js'
import { withDockExtra } from './star.js'
import { observedFeed } from './telemetry.js'
import { ReasonRow } from './ReasonRow.jsx'

const useLayoutEffectSafe = typeof document === 'undefined' ? useEffect : useLayoutEffect
const prefersReducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

const selectFeed = s => s
const selectSubagent = s => s.subagent !== null && s.subagent !== undefined
const selectBlank = s => s.blank === true
const selectPhase = s => s.phase
const selectLocale = s => s
const selectRev = s => s?.data?.rev ?? 0

export function Dock(props) {
  const { t, sessionId, useSession, useInput, inputActions, useFeed, useLocaleId, usePreview, useDocumentPortal, useMediaQuery, actions } = props

  const realFeed = useFeed(selectFeed)
  const due = props.useStar(selectFeed)
  const preview = typeof usePreview === 'function' ? usePreview(selectLocale) : false
  // The conversation link sample points at this conversation; on the new-conversation page (not
  // in the Host list yet) at another existing one, or the sample is left out.
  const sessionLinkId = preview ? actions.sampleSessionId?.(sessionId) ?? null : null
  const pool = useMemo(() => (preview ? samplePool(t, Date.now(), { sessionLinkId }) : []), [preview, t, sessionLinkId])
  const [rotation, setRotation] = useState(() => initialRotation(pool.length))
  useEffect(() => { setRotation(initialRotation(pool.length)) }, [pool.length, preview])
  const samples = useMemo(() => rotationItems(pool, rotation), [pool, rotation])
  const localeId = useLocaleId(selectLocale)
  const displayFeed = useMemo(() => preview ? realFeed : observedFeed(withDockExtra(realFeed, due, t), actions.observations), [realFeed, due, preview, t, localeId, actions])
  const feed = preview
    ? { status: 'ready', data: { state: 'ok', problems: [], rev: 0, max: 3, items: samples }, items: samples }
    : displayFeed
  const subagent = useSession(selectSubagent)
  const blank = useSession(selectBlank)
  // Hide for the rest of this front-end visit once the user sends a message here (REVISION-4).
  const submissions = useSession(submissionIds)
  const sentRef = useRef(null)
  if (sentRef.current === null || sentRef.current.sessionId !== sessionId) {
    sentRef.current = { sessionId, baseline: submissions, sent: false }
  }
  if (!sentRef.current.sent && sentSince(sentRef.current.baseline, submissions)) sentRef.current.sent = true
  const sentHere = sentRef.current.sent
  const phase = useInput(selectPhase)
  const draftEmpty = useInput(isDraftEmpty)
  const hoverCapable = useHoverCapable(useMediaQuery)
  const Portal = typeof useDocumentPortal === 'function' ? useDocumentPortal() : null
  const [feedback, setFeedback] = useState(null)
  const closeFeedback = useCallback(() => setFeedback(null), [])
  useEffect(closeFeedback, [sessionId, preview, closeFeedback])
  const focusComposer = useCallback(() => actions.focusInput(sessionId), [actions, sessionId])
  const presenceRef = useRef(null)
  const reasons = feedback && Portal ? <ReasonRow key={feedback.id} feedback={feedback} Portal={Portal} t={t} close={closeFeedback}
    dockRef={presenceRef} focusComposer={focusComposer} /> : null

  // After a removal the next entry slides under the resting pointer; pointer clicks on entry
  // bodies are briefly ignored (rules in ui/input-guard.js). × and ↗ stay live.
  const removal = useRef({ at: null, moved: true })
  useEffect(() => {
    // Only mouse movement releases the mouse rule; touch and pen rely on time alone.
    const onMove = (event) => { if (event.pointerType === 'mouse' || !event.pointerType) removal.current.moved = true }
    document.addEventListener('pointermove', onMove, true)
    return () => document.removeEventListener('pointermove', onMove, true)
  }, [])

  const use = useCallback((item, _index, info) => {
    if (item.sample) {
      // Samples never reach the Host: just show what using one does.
      inputActions.setDraft(item.prompt)
      actions.observations?.replaced(sessionId)
      requestAnimationFrame(() => actions.focusInput(sessionId))
      return true
    }
    if (isUseBlocked({ now: Date.now(), removedAt: removal.current.at, movedSince: removal.current.moved, pointerType: info?.pointerType ?? null })) {
      return false
    }
    if (item.offerId) {
      void actions.finishOffer(item.offerId, 'open')
      return true
    }
    if (item.projectStar) {
      actions.finishStar(true)
      return true
    }
    // Where the prompt goes (CONTRACT §19): the detail card of a pushed item may name this
    // conversation (`here`) or a conversation linked in the title; a plain click on a pushed item
    // opens a new conversation in its own workspace.
    const landed = item.observations?.clicked(item.id, item.prompt)
    const target = info?.target ?? (item.scope === 'other' ? 'home' : 'here')
    if (target !== 'here') {
      // Another conversation can fail to open: the entry counts as clicked only once the prompt is
      // in a composer; it is hidden meanwhile and comes back when that fails.
      const work = target === 'home'
        ? () => actions.openNewInWorkspace(sessionId, item.home.id, otherWorkspaceDraft(item.prompt, item.title), landed)
        : () => actions.openWithDraft(sessionId, target.sessionId, item.prompt, landed)
      void actions.clickAfter(item.id, sessionId, work)
      return undefined
    }
    // Order matters (PLAN §7): tell the Host first, then fill and focus the composer.
    // The dock only renders over an empty draft, so setDraft never replaces user text.
    actions.markClicked(item.id, sessionId)
    inputActions.setDraft(item.prompt)
    landed?.(sessionId)
    requestAnimationFrame(() => actions.focusInput(sessionId))
  }, [actions, inputActions, sessionId])

  // A quick second click right after a removal lands on the row that slid into place: ignore
  // pointer clicks on × too, with the same rule as the fill button (keyboard never blocked).
  const dismiss = useCallback((item, index, info) => {
    if (isUseBlocked({ now: Date.now(), removedAt: removal.current.at, movedSince: removal.current.moved, pointerType: info?.pointerType ?? null })) {
      return false
    }
    removal.current = { at: Date.now(), moved: false }
    if (item.offerId) {
      void actions.finishOffer(item.offerId, info?.reason === 'not-interested' ? 'not-interested' : 'dismiss')
      return true
    }
    if (item.projectStar) {
      actions.finishStar(false)
      return true
    }
    const accepted = !item.sample && actions.markSkipped(item.id, sessionId, info?.reason === 'not-interested' ? 'not-interested' : 'skip')
    if (info?.reason === 'not-interested' && info.rect) {
      setFeedback({ id: item.id, index, accepted, rect: info.rect, sample: item.sample, keyboard: info.keyboard })
    }
    if (item.sample) {
      // Removal demo: the next sample from the reserve slides in (cycling).
      const key = item.id.slice(item.id.indexOf('#') + 1)
      setRotation(prev => rotateAfterDismiss(prev, key, pool.length))
    }
    return true
  }, [actions, sessionId, pool.length])

  // Conversation links in titles (dsh://session/…): open through ui-workspace; a failure is told
  // under this composer, never turned into a web navigation.
  // The navigation is dropped when this dock is gone or shows another conversation by the time
  // the session list check finishes (the user moved on).
  const liveSession = useRef(sessionId)
  liveSession.current = sessionId
  useEffect(() => () => { liveSession.current = null }, [])
  const openSession = useCallback((id, options = {}) => actions.openSessionDetailed(id, {
    stillWanted: () => liveSession.current === sessionId && (options.stillWanted ? options.stillWanted() : true),
  }), [actions, sessionId])
  const onSessionFail = useCallback(reason => actions.notifyOpenFailed(sessionId, reason), [actions, sessionId])

  // A live update moved the suggestions under a resting pointer: same guard as after ×.
  const noteShift = useCallback(() => { removal.current = { at: Date.now(), moved: false } }, [])

  const env = useMemo(() => ({
    t, localeId, hoverCapable, Portal, use, dismiss, focusComposer, openSession, onSessionFail, noteShift,
    sessionTitle: actions.sessionTitle,
  }), [t, localeId, hoverCapable, Portal, use, dismiss, focusComposer, openSession, onSessionFail, noteShift, actions])

  const mode = dockMode({
    subagent,
    phase,
    draftEmpty,
    blank,
    status: feed.status,
    state: feed.data?.state ?? null,
    itemCount: feed.items.length,
  })
  // In preview, the badge (with its close button) stays even after every sample was hidden.
  const previewOnlyBadge = preview && mode === 'hidden'
    && dockMode({ subagent, phase, draftEmpty, blank, status: 'ready', state: 'ok', itemCount: 1 }) !== 'hidden'
  const visible = !sentHere && !(mode === 'hidden' && !previewOnlyBadge)

  // Show / hide motion (presence.js): the last content collapses while it fades, new content
  // grows in, so nothing around the composer jumps in one frame. Hooks stay above every return.
  const [presence, setPresence] = useState(() => presenceInitial(visible, prefersReducedMotion()))
  const nextPresence = presenceStep(presence, visible, prefersReducedMotion())
  if (nextPresence !== presence) setPresence(nextPresence)
  useEffect(() => {
    if (presence !== 'enter' && presence !== 'leave') return undefined
    const timer = setTimeout(() => setPresence(prev => presenceSettle(prev)), PRESENCE_MS)
    return () => clearTimeout(timer)
  }, [presence])
  // flex gap of DSH's composer stack: collapsed, the wrapper also takes back its gap.
  const [stackGap, setStackGap] = useState(0)
  useLayoutEffectSafe(() => {
    const parent = presenceRef.current?.parentElement
    if (!parent || typeof getComputedStyle !== 'function') return
    const gap = parseFloat(getComputedStyle(parent).rowGap)
    const next = Number.isFinite(gap) ? gap : 0
    if (next !== stackGap) setStackGap(next)
  })

  const lastBody = useRef(null)
  let body = null
  if (visible) {
    body = (
      <div className="tdx-dock" data-layout={mode} data-input={hoverCapable ? 'hover' : 'touch'} data-preview={preview ? 'true' : undefined}>
        {preview ? (
          <div className="tdx-preview-badge">
            <span className="tdx-preview-tag">{t('preview.badge')}</span>
            <span>{t('preview.note')}</span>
            <button type="button" className="tdx-hint-link tdx-preview-close" onClick={() => actions.setPreview(false)}>{t('preview.close')}</button>
          </div>
        ) : null}
        {mode === 'hidden'
          ? null
          : mode === 'hint'
            ? <ConfigHint state={feed.data.state} problems={feed.data.problems} t={t} openConfig={actions.openConfig} rev={feed.data.rev} />
            : mode === 'stack'
              ? <StackList items={feed.items} env={env} />
              : <RowStrip items={feed.items} env={env} />}
        {!preview && hintBelowItems({ blank, state: feed.data?.state ?? null, itemCount: feed.items.length })
          ? <div className="tdx-hint-below"><ConfigHint state={feed.data.state} problems={feed.data.problems} t={t} openConfig={actions.openConfig} rev={feed.data.rev} /></div>
          : null}
      </div>
    )
    lastBody.current = body
  } else if (nextPresence === 'leave') {
    // Same element tree as the last visible render: the lists stay mounted (no re-measure) while
    // they collapse; inert, so nothing in them can be clicked or focused on the way out.
    body = lastBody.current
  }
  if (nextPresence === 'gone' || body === null) {
    lastBody.current = visible ? lastBody.current : null
    return <>{reasons}</>
  }

  return (
    <>{reasons}<div
      ref={presenceRef}
      className="tdx-presence"
      data-phase={nextPresence}
      style={{ '--tdx-stack-gap': `${stackGap}px` }}
      inert={nextPresence === 'leave' ? true : undefined}
      aria-hidden={nextPresence === 'leave' ? 'true' : undefined}
    >
      <div className="tdx-presence-inner">{body}</div>
    </div></>
  )
}

/** Registered component: a render error in the dock hides it instead of breaking the composer. */
export function SafeDock(props) {
  // New suggestion data (rev) or another conversation gives a failed dock a fresh attempt.
  const rev = typeof props.useFeed === 'function' ? props.useFeed(selectRev) : 0
  return (
    <ErrorBoundary label="suggestions dock" resetKey={`${props.sessionId}:${rev}`}>
      <Dock {...props} />
    </ErrorBoundary>
  )
}
