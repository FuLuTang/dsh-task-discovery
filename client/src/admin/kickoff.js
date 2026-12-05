// Feedback after POST /main/create (revision 3 §8). Pure: covered by node:test.
// The Host answers { sessionId, kickoff } where kickoff tells whether the main agent's first
// setup turn was sent ('started') or will be retried on the next heartbeat ('deferred').
// Unknown or missing values (older Hosts) fall back to a plain "created".

/**
 * @param {unknown} res
 * @returns {{key:string, canOpen:boolean}}
 */
export function createFeedback(res) {
  const kickoff = res && typeof res === 'object' ? res.kickoff : undefined
  if (kickoff === 'started') return { key: 'main.createdKickoff', canOpen: true }
  if (kickoff === 'deferred') return { key: 'main.createdDeferred', canOpen: true }
  return { key: 'main.created', canOpen: true }
}

/** Whether /status shows the main agent busy; only optional fields, nothing new is required. */
export function mainBusy(main) {
  return !!main && typeof main === 'object' && (main.busy === true || main.running === true)
}
