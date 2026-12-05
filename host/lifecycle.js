// Hand-over between plugin instances across hot reloads. Each instance's
// shutdown promise is chained onto the previous one, so an instance started
// after A -> B -> C reloads waits until every earlier store is closed.

/**
 * Chain this instance's shutdown after the previous chain.
 * @param {Promise<unknown>|undefined|null} previous
 * @param {Promise<unknown>} own
 * @returns {Promise<void>} settles when both have settled (never rejects)
 */
export function chainShutdown(previous, own) {
  return Promise.allSettled([previous ?? Promise.resolve(), own]).then(() => undefined)
}

/**
 * Wait for a previous shutdown chain, bounded.
 * @param {Promise<unknown>|undefined|null} previous
 * @param {number} timeoutMs
 * @returns {Promise<boolean>} true when it settled in time
 */
export async function waitPrevious(previous, timeoutMs) {
  if (!previous || typeof previous.then !== 'function') return true
  /** @type {any} */
  let timer
  const settled = await Promise.race([
    Promise.resolve(previous).then(() => true, () => true),
    new Promise((r) => {
      timer = setTimeout(() => r(false), timeoutMs)
      timer.unref?.()
    }),
  ])
  clearTimeout(timer)
  return /** @type {boolean} */ (settled)
}
