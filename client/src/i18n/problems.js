// Map ItemsResponse.problems to localized text. Pure: covered by node:test.
import { pluralPick } from './plural.js'


/** Problem codes the Host may send (CONTRACT §4). */
export const PROBLEM_CODES = Object.freeze([
  'no-main-model', 'no-channel-model', 'main-missing', 'model-unavailable', 'sandbox-unavailable', 'preset-failed', 'store-failed',
])

/**
 * Locale key for one problem code; unknown codes map to the generic key.
 * @param {string} code
 */
export function problemKey(code) {
  return PROBLEM_CODES.includes(code) ? `problem.${code}` : 'problem.unknown'
}

/**
 * One line describing every problem, deduplicated by code.
 * Unknown codes use the Host's English message when it sent one.
 * @param {{code:string,message:string}[]} problems
 * @param {(key:string, params?:object) => string} t
 * @returns {string} empty when there is nothing to say.
 */
export function describeProblems(problems, t) {
  const seen = new Set()
  const parts = []
  for (const problem of problems) {
    if (seen.has(problem.code)) continue
    seen.add(problem.code)
    const key = problemKey(problem.code)
    parts.push(key === 'problem.unknown' && problem.message ? problem.message : t(key))
  }
  return joinSentences(parts, t('hint.separator'))
}

/**
 * Join sentence-case messages into one line. After an ASCII separator ("; ") a following part
 * loses its leading capital ("No model…; the sandbox…"); acronyms ("DSH …") and CJK stay.
 * @param {string[]} parts
 * @param {string} separator
 */
export function joinSentences(parts, separator) {
  const ascii = /^[\x20-\x7e]+$/.test(separator)
  return parts
    .map((part, i) => (i > 0 && ascii && /^[A-Z][a-z]/.test(part) ? part[0].toLowerCase() + part.slice(1) : part))
    .join(separator)
}

/**
 * Plural key for a count: `<base>.<category>` when the dictionary has it, else `<base>.other`.
 * Without t (tests, callers that cannot look up), one / other only.
 */
export function pluralKey(base, count, t, lang) {
  if (!t) return `${base}.${count === 1 ? 'one' : 'other'}`
  return pluralPick(t, base, count, `${base}.other`, lang)
}
