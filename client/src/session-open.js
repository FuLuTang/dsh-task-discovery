// Open a DSH conversation from plugin UI, confirming first that the client knows it.
// Pure enough for node:test: all DSH services are passed in.
//
// Availability follows the host's own rule (dsh-client-ui-schedule/src/client/session-link.ts):
// membership comes from SessionListState.ids (byId also carries local fallback rows), and an id in
// WorkspaceSnapshot.archivedSessionIds is "archived".

const REFRESH_TIMEOUT_MS = 2500

/**
 * @returns {'available'|'archived'|'unavailable'}
 */
export function sessionAvailability(sessions, workspaces, id) {
  try {
    const ws = workspaces?.list?.getSnapshot?.()
    if (ws && Array.isArray(ws.archivedSessionIds) && ws.archivedSessionIds.includes(id)) return 'archived'
    const snapshot = sessions?.list?.getSnapshot?.()
    return snapshot && Array.isArray(snapshot.ids) && snapshot.ids.includes(id) ? 'available' : 'unavailable'
  } catch {
    return 'unavailable'
  }
}

/** A conversation's durable title, or null when the client does not know one (not loaded, untitled). */
export function sessionTitle(sessions, id) {
  try {
    const title = sessions?.list?.getSnapshot?.()?.byId?.[id]?.title
    return typeof title === 'string' && title.trim() ? title.trim() : null
  } catch {
    return null
  }
}

/**
 * @param {string} id
 * @param {{sessions?:any, workspaces?:any, workspace?:{openSession?:Function}, warn?:(e:unknown)=>void,
 *   timeoutMs?:number, stillWanted?:() => boolean}} deps
 *   stillWanted: checked after the list refresh; false (the user moved on) cancels the navigation.
 * @returns {Promise<{ok:true} | {ok:false, reason:'unavailable'|'archived'|'cancelled'|'failed'}>}
 */
export async function openSessionResult(id, { sessions, workspaces, workspace, warn, timeoutMs = REFRESH_TIMEOUT_MS, stillWanted } = {}) {
  if (!workspace || typeof workspace.openSession !== 'function') return { ok: false, reason: 'failed' }
  if (!id) return { ok: false, reason: 'unavailable' }
  let state = sessionAvailability(sessions, workspaces, id)
  if (state === 'unavailable' && typeof sessions?.refresh === 'function') {
    // Not in the list yet (just created, list not loaded): refresh once, bounded in time.
    await Promise.race([
      Promise.resolve().then(() => sessions.refresh()).catch(() => {}),
      new Promise(resolve => setTimeout(resolve, timeoutMs)),
    ])
    if (stillWanted && !stillWanted()) return { ok: false, reason: 'cancelled' }
    state = sessionAvailability(sessions, workspaces, id)
  }
  if (state !== 'available') return { ok: false, reason: state }
  try {
    workspace.openSession(id)
    return { ok: true }
  } catch (error) {
    warn?.(error)
    return { ok: false, reason: 'failed' }
  }
}
