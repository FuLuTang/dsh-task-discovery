// Dictionary key for a "did not start" reason (POST /run, POST /channels/:id/wake). Pure.
// The Host answers `unconfigured` both when models are missing and when only the main
// conversation is missing; the current problems tell which, so the text can say what to do.

/**
 * @param {'banner.runReason'|'ch.wakeReason'} prefix
 * @param {string|undefined} reason
 * @param {{code:string}[]|undefined} problems - latest /status problems.
 * @returns {string|null} dictionary key, or null when there is no reason
 */
export function notStartedKey(prefix, reason, problems) {
  if (!reason) return null
  if (reason === 'unconfigured') {
    const codes = new Set((problems ?? []).map(p => p?.code))
    if (codes.has('no-main-model') || codes.has('no-channel-model')) return `${prefix}.unconfigured-models`
    if (codes.has('main-missing')) return `${prefix}.main-missing`
  }
  return `${prefix}.${reason}`
}
