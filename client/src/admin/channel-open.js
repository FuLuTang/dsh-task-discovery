// Target for opening a channel's subagent conversation. Pure: covered by node:test.

/**
 * POST /channels/:id/open answers { parentSessionId, childSessionId } (revision 3). The client
 * navigation must get the full subagent address: a bare child id throws synchronously when the
 * parent's subagent catalog is not loaded yet. Older Hosts answered { sessionId }.
 * @param {unknown} res
 * @returns {string|{parentSessionId:string, childSessionId:string, mode:string}|null}
 */
export function channelOpenTarget(res) {
  if (!res || typeof res !== 'object') return null
  const { parentSessionId, childSessionId, sessionId, mode } = res
  if (typeof parentSessionId === 'string' && parentSessionId && typeof childSessionId === 'string' && childSessionId) {
    return { parentSessionId, childSessionId, mode: typeof mode === 'string' ? mode : 'continuable' }
  }
  if (typeof sessionId === 'string' && sessionId) return sessionId
  return null
}
