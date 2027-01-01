// Stable rejection codes. Only syntax is checked in the browser; policy stays on the Host.
export const CLI_ERRORS = Object.freeze({
  patternEmpty: 'pattern-empty', patternLong: 'pattern-long', patternInvalid: 'pattern-invalid',
  patternBroad: 'pattern-broad', reasonEmpty: 'reason-empty',
})
const MAX_PATTERN = 500

export function compileRule(pattern) {
  return new RegExp(`^(?:${pattern})$`, 's')
}

/** @returns {{ok:true, re:RegExp} | {ok:false, reasonCode:string, message:string}} */
export function checkPattern(pattern) {
  if (typeof pattern !== 'string' || !pattern.trim()) return { ok: false, reasonCode: CLI_ERRORS.patternEmpty, message: 'pattern must be a non-empty string' }
  if (pattern.length > MAX_PATTERN) return { ok: false, reasonCode: CLI_ERRORS.patternLong, message: `pattern must be at most ${MAX_PATTERN} characters` }
  try {
    return { ok: true, re: compileRule(pattern) }
  } catch (err) {
    return { ok: false, reasonCode: CLI_ERRORS.patternInvalid, message: `invalid regular expression: ${err.message}` }
  }
}

export const hasRuleReason = reason => typeof reason === 'string' && !!reason.trim()
