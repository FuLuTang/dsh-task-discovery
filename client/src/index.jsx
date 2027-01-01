// Client half of dsh-task-discovery.
//
// Built by scripts/build-client.mjs into ../client.js, wrapped as
//   window.__ModuleLoader__.load({ id: 'dsh-task-discovery', factory(require) { ... } })
// The cordis Loader reads `inject` and `apply` from the exports.
//
// Surfaces register through SURFACES and share one store (cache + SSE), locale and
// navigation helpers: the composer dock, the management page (plugins.bundle.config, keyed by
// PACKAGE_NAME) and the sidebar workspace badges (our own overlay; see sidebar/badges.js).

import { LOCALE_NS, PACKAGE_NAME } from './constants.js'
import { createFeedStore } from './api/feed-store.js'
import { watchPresence } from './api/watch-presence.js'
import { localeIdSource, registerLocale } from './i18n/index.js'
import { injectStyles } from './styles/inject.js'
import { installModalityTracker } from './ui/input-guard.js'
import { createBadgesSource, createPreviewSource } from './dock/preview.js'
import { openSessionResult, sessionTitle as sessionTitleOf } from './session-open.js'
import { registerDock } from './dock/register.js'
import { registerAdmin } from './admin/register.js'
import { registerSidebarBadges } from './sidebar/register.js'

export const name = PACKAGE_NAME

/**
 * Required services. `uiResponsive` provides the useMediaQuery standard prop; `sessions`
 * resolves a session's composer for focus and notices. Optional services
 * (pluginNavigation, layout) are read with ctx.get at call time.
 */
export const inject = ['slots', 'locale', 'sessions', 'uiResponsive']

/** Each surface: (ctx, shared) => void. */
const SURFACES = [registerDock, registerAdmin, registerSidebarBadges]

export function apply(ctx) {
  injectStyles(ctx)
  ctx.effect(() => watchPresence(ctx.locale), `${PACKAGE_NAME}: page presence`)
  ctx.effect(() => installModalityTracker(document), `${PACKAGE_NAME}: input modality`)
  registerLocale(ctx)
  const t = ctx.locale.bind(LOCALE_NS)

  /** The session's composer facade (ui-conversation SessionInput), or undefined. */
  const conversationInput = (sessionId) => {
    try {
      const scoped = ctx.sessions.scope(sessionId)
      return scoped?.get('conversation')?.input?.for?.(scoped)
    } catch {
      return undefined
    }
  }

  const store = createFeedStore({
    sessionFor: id => ctx.sessions.binding(id)?.session,
    onMarkFailed(kind, sessionId) {
      const text = t(kind === 'click' ? 'notice.clickFailed' : 'notice.skipFailed')
      const input = sessionId ? conversationInput(sessionId) : undefined
      if (input && typeof input.notify === 'function') input.notify(kind === 'skip' ? 'error' : 'info', text)
      else console.warn(`[${PACKAGE_NAME}] ${text}`)
    },
  })
  ctx.effect(() => () => store.dispose(), `${PACKAGE_NAME}: feed store`)

  /** Open this bundle's page in the Plugins panel; fall back to the panel itself. */
  const openConfig = () => {
    const navigation = ctx.get('pluginNavigation')
    if (navigation && typeof navigation.openBundle === 'function') {
      navigation.openBundle(PACKAGE_NAME)
      return
    }
    const layout = ctx.get('layout')
    if (layout && typeof layout.selectPanel === 'function') layout.selectPanel('plugins')
  }

  /**
   * Show a session in the main area (ui-workspace openSession). The id is first confirmed in the
   * client's session list (refreshed once when missing), because navigating to an unknown id throws
   * or does nothing; see client/src/session-open.js.
   * @returns {Promise<{ok:boolean, reason?:string}>} see openSessionResult.
   */
  const openSessionDetailed = (id, options = {}) => openSessionResult(id, {
    sessions: ctx.sessions,
    workspaces: ctx.get('workspaces'),
    workspace: ctx.get('uiWorkspace'),
    warn: error => console.warn(`[${PACKAGE_NAME}] openSession failed`, error),
    ...options,
  })
  /** @returns {Promise<boolean>} */
  const openSession = async id => (await openSessionDetailed(id)).ok

  const shared = {
    store,
    t,
    localeIdSource: localeIdSource(ctx.locale),
    previewSource: createPreviewSource(),
    badgesSource: createBadgesSource(),
    /**
     * Target of the preview's conversation-link sample: this conversation when the Host lists it,
     * else the first listed one (the new-conversation page is not listed yet), else none.
     */
    sampleSessionId(current) {
      try {
        const ids = ctx.sessions?.list?.getSnapshot?.()?.ids ?? []
        if (current && ids.includes(current)) return current
        return ids[0] ?? null
      } catch {
        return null
      }
    },
    openSessionDetailed,
    sessionTitle: id => sessionTitleOf(ctx.sessions, id),
    conversationInput,
    openConfig,
    openSession,
  }
  for (const register of SURFACES) register(ctx, shared)
}
