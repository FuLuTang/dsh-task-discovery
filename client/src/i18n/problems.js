// Map ItemsResponse.problems to localized text. Pure: covered by node:test.
import { pluralPick } from './plural.js'
import { effortLabel } from './effort.js'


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
 * One line describing every problem, deduplicated by code and unavailable effort.
 * Unknown codes use the Host's English message when it sent one.
 * @param {{code:string,message:string,reasoningEffort?:string}[]} problems
 * @param {(key:string, params?:object) => string} t
 * @returns {string} empty when there is nothing to say.
 */
export function describeProblems(problems, t) {
  const seen = new Set()
  const parts = []
  for (const problem of problems) {
    const effort = problem.code === 'model-unavailable' && problem.reasoningEffort
    const id = effort ? `${problem.code}:${effort}` : problem.code
    if (seen.has(id)) continue
    seen.add(id)
    if (effort) {
      parts.push(t('effort.unsupported', { effort: effortLabel(t, effort) }))
      continue
    }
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
