// Demo page for the README media: the DSH shell look-alike (../shell) with the plugin's REAL dock
// (client/src/dock/Dock.jsx via SafeDock) and its real CSS / sidebar badges, fed by fake DSH props.
//
// window.__DEMO_CONFIG__ (set by lib/page.mjs before load):
//   { lang, hover, sidebarWidth, strings, fish, wordmark, sidebar, initialPage,
//     pages: { new: {workspaceKey, items}, row: {workspaceKey, title, messages, items} } }
// window.__demo (page API, see lib/page.mjs for the Node side):
//   page() / goto(page) / draft() / setDraft(text) / submit() / resetConversation() / focusInput()

import { createElement, useCallback, useLayoutEffect, useMemo, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { SafeDock } from '../../../client/src/dock/Dock.jsx'
import { demoT } from '../lib/demo-dictionaries.js'
import { injectStyles } from '../../../client/src/styles/inject.js'
import { installModalityTracker } from '../../../client/src/ui/input-guard.js'
import { HOVER_QUERY } from '../../../client/src/ui/hooks.js'
import { installSidebarBadges } from '../../../client/src/sidebar/badges.js'
import { Shell } from '../shell/Shell.jsx'
import { installHostIcons } from '../host-icons.js'

const config = window.__DEMO_CONFIG__
if (!config) throw new Error('window.__DEMO_CONFIG__ missing')
document.documentElement.lang = config.lang

// ---------- tiny external stores, read through selector hooks like DSH's ----------
function createStore(initial) {
  let state = initial
  const listeners = new Set()
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) }
      for (const fn of listeners) fn()
    },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
  }
}
const selectorHook = store => selector => useSyncExternalStore(store.subscribe, () => selector(store.get()))

const sessionIds = { new: 'demo-session-new', row: 'demo-session-row' }
const app = createStore({ page: config.initialPage, messages: config.pages.row.messages })
const sessions = {
  new: createStore({ blank: true, subagent: null, pendingSubmissions: [] }),
  row: createStore({ blank: false, subagent: null, pendingSubmissions: [] }),
}
const inputs = {
  new: createStore({ phase: 'plain', draft: '', attachmentIds: [] }),
  row: createStore({ phase: 'plain', draft: '', attachmentIds: [] }),
}
// verifiedAt = now (the page clock; lib/virtual-time.mjs may drive it).
const feedFor = items => createStore({
  status: 'ready',
  data: { state: 'ok', problems: [], rev: 1, max: 3, items },
  items,
})
// Same fallbacks as the Host's toItemView (host/core/lists.js): detail ↔ prompt, kind,
// shortTitle / actionLabel null when absent, channelIcon null.
const stamp = items => items.map(item => ({
  channelIcon: null,
  ...item,
  prompt: item.prompt ?? item.detail,
  detail: item.detail ?? item.prompt,
  kind: item.kind === 'discovery' ? 'discovery' : 'reminder',
  shortTitle: item.shortTitle ?? null,
  actionLabel: item.actionLabel ?? null,
  verifiedAt: Date.now(),
}))
const feeds = { new: feedFor(stamp(config.pages.new.items)), row: feedFor(stamp(config.pages.row.items)) }

// ---------- the props DSH hands a conversation.input.dock entry ----------
// t: like ctx.locale.bind(ns): dictionary lookup, key as fallback, {name} interpolation.
const t = demoT(config.lang)
const useLocaleId = selector => selector(config.lang)
const usePreview = selector => selector(false)
// ui-responsive's useMediaQuery: the mouse pass is hover-capable, the touch pass is not.
const useMediaQuery = query => (query === HOVER_QUERY ? !!config.hover : false)
function Portal({ children, onKeyDown }) {
  return createPortal(createElement('div', { onKeyDown, 'data-demo-portal': '' }, children), document.body)
}
const useDocumentPortal = () => Portal

const inputEl = { current: null }
const focusInput = () => {
  const el = inputEl.current
  if (!el) return
  el.focus()
  el.setSelectionRange(el.value.length, el.value.length)
}
// Same keys as client/src/dock/register.js. Nothing leaves the page: opening another
// conversation or workspace is not part of any take, so those resolve false (not opened).
const actions = Object.freeze({
  markClicked: () => {},
  markSkipped: () => {},
  clickAfter: async (_id, _sessionId, work) => work(),
  sessionTitle: () => null,
  openWithDraft: async () => false,
  openNewInWorkspace: async () => false,
  focusInput: () => focusInput(),
  openConfig: () => {},
  openSessionDetailed: async () => false,
  notifyOpenFailed: () => {},
  setPreview: () => {},
  sampleSessionId: () => null,
})

const dockProps = Object.fromEntries(['new', 'row'].map(page => [page, {
  t,
  sessionId: sessionIds[page],
  useSession: selectorHook(sessions[page]),
  useInput: selectorHook(inputs[page]),
  inputActions: { setDraft: text => inputs[page].set({ draft: text }) },
  useFeed: selectorHook(feeds[page]),
  useLocaleId,
  usePreview,
  useDocumentPortal,
  useMediaQuery,
  actions,
}]))

let submissionSeq = 0
function submit() {
  const page = app.get().page
  const text = inputs[page].get().draft
  if (text.trim() === '') return
  submissionSeq += 1
  sessions[page].set(s => ({ pendingSubmissions: [...s.pendingSubmissions, { requestId: `demo-request-${submissionSeq}` }] }))
  inputs[page].set({ draft: '' })
  if (page === 'row') app.set(s => ({ messages: [...s.messages, { role: 'user', text }] }))
}

function App() {
  const { page, messages } = useSyncExternalStore(app.subscribe, app.get)
  const draft = useSyncExternalStore(inputs[page].subscribe, () => inputs[page].get().draft)
  const onDraft = useCallback(value => inputs[page].set({ draft: value }), [page])
  const current = useMemo(() => ({ page }), [page])
  // After the shell scrolled the transcript to the bottom (its own layout effect runs first).
  useLayoutEffect(() => { if (page === 'row') window.__demo.alignTranscript() }, [page, messages])
  return createElement(Shell, {
    config,
    current,
    messages,
    draft,
    onDraft,
    onSubmit: submit,
    inputRef: inputEl,
    // key: another conversation remounts the entry, as DSH's slot does.
    dock: createElement(SafeDock, { key: sessionIds[page], ...dockProps[page] }),
    onNew: () => app.set({ page: 'new' }),
    onOpen: (key, title) => { if (key === config.pages.row.workspaceKey && title === config.pages.row.title) app.set({ page: 'row' }) },
  })
}

// Plugin side effects the real client entry installs (client/src/index.jsx): stylesheet,
// input-modality tracker, sidebar badges (counts from content.js).
// Colour icons come from the Host (CONTRACT §12): serve the two routes from assets/*.json.
installHostIcons()
const fakeCtx = { effect: fn => fn() }
injectStyles(fakeCtx)
installModalityTracker(document)
installSidebarBadges({
  loadCounts: async () => new Map(config.sidebar.map(ws => [ws.key, ws.badge])),
  setInterval: () => 0,
  clearInterval: () => {},
})

window.__demo = {
  page: () => app.get().page,
  goto: page => app.set({ page }),
  draft: () => inputs[app.get().page].get().draft,
  setDraft: text => inputs[app.get().page].set({ draft: text }),
  submit,
  // GIF 3: the conversation as it was at the start (messages sent during the take removed).
  resetConversation: () => app.set({ messages: config.pages.row.messages }),
  focusInput,
  // GIF 2 / GIF 3: the transcript is scrolled to the bottom; when that leaves a message cut in
  // half under the header, push the transcript up (extra bottom padding) until the top edge falls
  // in the gap below that message, so no half line shows under the header.
  alignTranscript: () => {
    const scroll = document.querySelector('.sh-scroll-body')
    const pad = document.querySelector('.sh-chat-scroll')
    const column = document.querySelector('[data-shell-region="messages"]')
    if (!scroll || !pad || !column) return 0
    pad.style.paddingBottom = ''
    scroll.scrollTop = scroll.scrollHeight
    const top = scroll.getBoundingClientRect().top
    const cut = [...column.children].find((el) => { const r = el.getBoundingClientRect(); return r.top < top && r.bottom > top })
    if (!cut) return 0
    const shift = Math.ceil(cut.getBoundingClientRect().bottom - top) + 4
    pad.style.paddingBottom = `${parseFloat(getComputedStyle(pad).paddingBottom) + shift}px`
    scroll.scrollTop = scroll.scrollHeight
    return shift
  },
  ready: false,
}

createRoot(document.getElementById('root')).render(createElement(App))
document.fonts.ready.then(() => { window.__demo.ready = true })
