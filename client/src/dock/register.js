// Register the suggestions dock into conversation.input.dock.

import { DOCK_ENTRY_ID, DOCK_ORDER, DOCK_SLOT, LOCALE_NS } from '../constants.js'
import { SafeDock as Dock } from './Dock.jsx'
import { createStarSource } from './star.js'
import { apiRequest } from '../api/http.js'
import { openWithDraft } from '../admin/main-draft.js'
import { adminApi } from '../admin/api.js'

/**
 * @param {object} ctx - Client plugin context (slots, locale injected).
 * @param {object} shared - surfaces' shared services, see index.jsx.
 */
export function registerDock(ctx, shared) {
  const star = createStarSource()
  const { store, localeIdSource, previewSource, conversationInput, openConfig, openSessionDetailed, openSession, sessionTitle, sampleSessionId, t } = shared

  /** Notice under the composer of the conversation the user is in. */
  const notify = (sessionId, text) => {
    const input = sessionId ? conversationInput(sessionId) : undefined
    if (input && typeof input.notify === 'function') input.notify('error', text)
    else console.warn(`[dsh-task-discovery] ${text}`)
  }
  /** Open a conversation with text left in its composer; tell `from` when that fails. Resolves true when the text landed. */
  const draftIn = async (from, target, text, references, landed) => {
    if (await openWithDraft({ sessionId: target, text, references, openSession, inputFor: conversationInput })) {
      landed?.(target)
      return true
    }
    notify(from, t('dock.openSessionFailed'))
    return false
  }

  // One stable actions object: the inject factory may run per binding, and identity
  // churn would defeat the component's memoization.
  const actions = Object.freeze({
    finishStar: star.finish,
    finishOffer: (id, action) => store.finishOffer(id, action, async text => {
      const { sessionId } = await adminApi.openMain()
      return openWithDraft({ sessionId, text, openSession, inputFor: conversationInput })
    }),
    markClicked: (id, sessionId) => { void store.markClicked(id, sessionId) },
    observations: store.observations,
    markSkipped: (id, sessionId, reason) => store.markSkipped(id, sessionId, reason),
    /** Mark clicked only when `work` (resolves true) got the prompt into a composer. */
    clickAfter: (id, sessionId, work) => store.clickAfter(id, sessionId, work),
    sessionTitle: id => sessionTitle(id),
    focusInput: (sessionId) => { conversationInput(sessionId)?.focus() },
    openConfig,
    openSessionDetailed: (id, options) => openSessionDetailed(id, options),
    notifyOpenFailed: (sessionId, reason) => {
      notify(sessionId, t(reason === 'archived' ? 'dock.openSessionArchived' : 'dock.openSessionFailed'))
    },
    /** Open an existing conversation with a draft (CONTRACT §19). Resolves true when the draft landed. */
    openWithDraft: (from, target, text, landed) => draftIn(from, target, text, undefined, landed),
    /** A new ordinary conversation in a workspace, created by the Host, opened with a draft (CONTRACT §19). Resolves true when the draft landed. */
    openNewInWorkspace: async (from, workspaceId, { text, references }, landed) => {
      let created
      try {
        created = await apiRequest('POST', `workspaces/${encodeURIComponent(workspaceId)}/sessions`)
      } catch {
        notify(from, t('dock.newSessionFailed'))
        return false
      }
      return draftIn(from, created.sessionId, text, references, landed)
    },
    setPreview: value => previewSource.set(value),
    sampleSessionId: current => sampleSessionId(current),
  })

  ctx.slots.inject(DOCK_SLOT, () => ctx.slots.register({
    name: DOCK_SLOT,
    id: DOCK_ENTRY_ID,
    order: DOCK_ORDER,
    label: () => t('dock.region'),
    locale: LOCALE_NS,
    inject: sessionId => ({
      hooks: { feed: store.sourceFor(sessionId), localeId: localeIdSource, preview: previewSource, star },
      actions,
    }),
  }, Dock))
}
