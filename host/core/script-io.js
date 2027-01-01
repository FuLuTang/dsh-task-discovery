// Script stdin construction, stdout parsing / validation and folding of run
// results into channel state (CONTRACT section 6).

import { createHash } from 'node:crypto'
import { lastReadAt } from './channels.js'
import { isFiniteNumber, isHttpUrl, isNonEmptyString, isPlainObject, truncateUtf8 } from './util.js'

/** @typedef {import('./types.js').TdScript} TdScript */
/** @typedef {import('./types.js').TdChannel} TdChannel */
/** @typedef {import('./types.js').TdPendingItem} TdPendingItem */

export const MAX_OUTPUT_BYTES = 256 * 1024
export const SNAPSHOT_TEXT_BYTES = 16 * 1024
export const MAX_ITEM_TEXT_BYTES = 16 * 1024
/** Oldest pending items are dropped beyond this many per channel. */
export const MAX_PENDING_PER_CHANNEL = 200
export const ANCHOR_STATES = /** @type {const} */ (['open', 'closed', 'unknown'])

/**
 * JSON text written to the script's stdin.
 * @param {{progress:unknown, anchors:{externalId:string, url:string|null}[], now:number}} input
 * @returns {string}
 */
export function buildStdin({ progress, anchors, now }) {
  return JSON.stringify({ progress: progress === undefined ? null : progress, anchors, now })
}

/** @param {string|Uint8Array} out */
const byteLength = (out) => (typeof out === 'string' ? Buffer.byteLength(out, 'utf8') : out.byteLength)
/** @param {string|Uint8Array} out */
const asText = (out) => (typeof out === 'string' ? out : Buffer.from(out).toString('utf8'))

/**
 * @typedef {{externalId:string|null, url:string|null, time:number|null, text:string}} ScriptItem
 * @typedef {{ok:true, items:ScriptItem[], anchors:Record<string,'open'|'closed'|'unknown'>, hasProgress:boolean, progress:unknown}
 *   | {ok:false, code:'output-too-large'|'invalid-json'|'invalid-shape', message:string}} ParsedJson
 */

/**
 * Parse and validate json-mode stdout.
 * @param {string|Uint8Array} stdout
 * @returns {ParsedJson}
 */
export function parseJsonOutput(stdout) {
  if (byteLength(stdout) > MAX_OUTPUT_BYTES) return { ok: false, code: 'output-too-large', message: `stdout exceeds ${MAX_OUTPUT_BYTES} bytes` }
  /** @type {unknown} */
  let data
  try {
    // Large integer cursors must arrive as strings: JSON.parse rounds unsafe numbers before storage.
    data = JSON.parse(asText(stdout))
  } catch (err) {
    return { ok: false, code: 'invalid-json', message: `stdout is not valid JSON: ${/** @type {Error} */ (err).message}` }
  }
  const bad = (/** @type {string} */ message) => ({ ok: /** @type {const} */ (false), code: /** @type {const} */ ('invalid-shape'), message })
  // Unknown top-level keys are ignored so scripts may emit extra debug fields.
  if (!isPlainObject(data)) return bad('top level must be an object')
  /** @type {ScriptItem[]} */
  const items = []
  if (data.items !== undefined && data.items !== null) {
    if (!Array.isArray(data.items)) return bad('items must be an array')
    for (let i = 0; i < data.items.length; i++) {
      const it = data.items[i]
      if (!isPlainObject(it)) return bad(`items[${i}] must be an object`)
      const { externalId = null, url = null, time = null, text } = /** @type {any} */ (it)
      if (externalId !== null && !isNonEmptyString(externalId)) return bad(`items[${i}].externalId must be a non-empty string or null`)
      if (url !== null && typeof url !== 'string') return bad(`items[${i}].url must be a string or null`)
      if (time !== null && !isFiniteNumber(time)) return bad(`items[${i}].time must be a number or null`)
      if (!isNonEmptyString(text)) return bad(`items[${i}].text must be a non-empty string`)
      // Non-http(s) links are dropped rather than failing the whole run.
      items.push({ externalId, url: isHttpUrl(url) ? url : null, time, text: truncateUtf8(text, MAX_ITEM_TEXT_BYTES).text })
    }
  }
  /** @type {Record<string,'open'|'closed'|'unknown'>} */
  const anchors = {}
  if (data.anchors !== undefined && data.anchors !== null) {
    if (!isPlainObject(data.anchors)) return bad('anchors must be an object')
    for (const [ext, state] of Object.entries(data.anchors)) {
      if (!ANCHOR_STATES.includes(/** @type {any} */ (state))) return bad(`anchors["${ext}"] must be open, closed or unknown`)
      anchors[ext] = /** @type {'open'|'closed'|'unknown'} */ (state)
    }
  }
  const hasProgress = Object.hasOwn(data, 'progress')
  return { ok: true, items, anchors, hasProgress, progress: hasProgress ? data.progress : undefined }
}

/**
 * SHA-256 hex of stdout bytes.
 * @param {string|Uint8Array} stdout
 */
export function hashOutput(stdout) {
  return createHash('sha256').update(typeof stdout === 'string' ? Buffer.from(stdout, 'utf8') : stdout).digest('hex')
}

/**
 * Process facts produced by the runner (host/probe.js, later stage).
 * @typedef {object} RunOutcome
 * @property {number|null} exitCode
 * @property {string|null} [signal]
 * @property {boolean} [timedOut]
 * @property {boolean} [outputOverflow] runner stopped reading after MAX_OUTPUT_BYTES
 * @property {string|null} [spawnError] e.g. sandbox unavailable, ENOENT
 * @property {string|Uint8Array} stdout
 * @property {string} [stderr]
 */

/**
 * @typedef {object} RunEvaluation
 * @property {boolean} ok
 * @property {string|null} error
 * @property {string|null} blocked reason given by the runtime guard when it stopped the run (the command allowlist), else null
 * @property {TdPendingItem[]} pending new pending items
 * @property {Record<string,'open'|'closed'|'unknown'>} anchors
 * @property {boolean} progressChanged
 * @property {unknown} progress new progress (equals old when unchanged)
 */

/**
 * Turn a script run into pending items, anchor states and new progress.
 * Failures never advance progress.
 * @param {object} args
 * @param {TdScript} args.script
 * @param {RunOutcome} args.outcome
 * @param {number} args.now
 * @returns {RunEvaluation}
 */
export function evaluateRun({ script, outcome, now }) {
  const fail = (/** @type {string} */ error, /** @type {string|null} */ blocked = null) => ({ ok: false, error, blocked, pending: [], anchors: {}, progressChanged: false, progress: script.progress })
  if (outcome.spawnError) return fail(`spawn failed: ${outcome.spawnError}`)
  if (outcome.timedOut) return fail(`timed out after ${script.timeoutSec}s`)
  if (outcome.outputOverflow || byteLength(outcome.stdout) > MAX_OUTPUT_BYTES) return fail(`output exceeds ${MAX_OUTPUT_BYTES} bytes`)
  // The runtime guard stopped something: the run fails, whatever the exit code (a shell may go on).
  {
    const line = String(outcome.stderr || '').split('\n').reverse().find((l) => l.startsWith('TD-BLOCKED:'))
    if (line) {
      const reason = line.slice('TD-BLOCKED:'.length).trim()
      return fail(`blocked by the command allowlist: ${reason}`, reason)
    }
  }
  if (outcome.exitCode !== 0) {
    const tail = (outcome.stderr || '').trim().slice(-500)
    return fail(`exited with ${outcome.exitCode === null ? `signal ${outcome.signal ?? 'unknown'}` : `code ${outcome.exitCode}`}${tail ? `: ${tail}` : ''}`)
  }

  if (script.mode === 'snapshot') {
    const hash = hashOutput(outcome.stdout)
    const prev = isPlainObject(script.progress) && typeof script.progress.hash === 'string' ? script.progress.hash : null
    const progress = { hash }
    if (prev === null || prev === hash) {
      return { ok: true, error: null, blocked: null, pending: [], anchors: {}, progressChanged: prev === null, progress: prev === null ? progress : script.progress }
    }
    const text = truncateUtf8(asText(outcome.stdout), SNAPSHOT_TEXT_BYTES).text
    /** @type {TdPendingItem} */
    const item = { scriptId: script.id, at: now, externalId: null, url: null, time: null, text: text || '(empty output)' }
    return { ok: true, error: null, blocked: null, pending: [item], anchors: {}, progressChanged: true, progress }
  }

  const parsed = parseJsonOutput(outcome.stdout)
  if (!parsed.ok) return fail(parsed.message)
  /** @type {TdPendingItem[]} */
  const pending = parsed.items.map((it) => ({ scriptId: script.id, at: now, externalId: it.externalId, url: it.url, time: it.time, text: it.text }))
  const progressChanged = parsed.hasProgress && JSON.stringify(parsed.progress) !== JSON.stringify(script.progress)
  return { ok: true, error: null, blocked: null, pending, anchors: parsed.anchors, progressChanged, progress: parsed.hasProgress ? parsed.progress : script.progress }
}

/**
 * Merge new pending items: an item with the same (scriptId, externalId) as an
 * existing one replaces it; oldest items are dropped beyond the cap.
 * @param {TdPendingItem[]} existing
 * @param {TdPendingItem[]} incoming
 * @param {number} [cap]
 * @returns {TdPendingItem[]}
 */
export function mergePending(existing, incoming, cap = MAX_PENDING_PER_CHANNEL) {
  const key = (/** @type {TdPendingItem} */ p) => (p.externalId ? `${p.scriptId}\u0000${p.externalId}` : null)
  const incomingKeys = new Set(incoming.map(key).filter(Boolean))
  const merged = [...existing.filter((p) => !incomingKeys.has(key(p))), ...incoming]
  return merged.length > cap ? merged.slice(merged.length - cap) : merged
}

/**
 * Fold one script's evaluation into the channel (script progress / lastRunAt /
 * lastError and channel pending). Does not touch failStreak; see applyRoundOutcome.
 * @param {TdChannel} channel
 * @param {string} scriptId
 * @param {RunEvaluation} evaluation
 * @param {number} now
 * @returns {TdChannel}
 */
export function foldRunResult(channel, scriptId, evaluation, now) {
  const scripts = channel.scripts.map((s) =>
    s.id === scriptId
      ? { ...s, lastRunAt: now, lastError: evaluation.ok ? null : evaluation.error, progress: evaluation.ok ? evaluation.progress : s.progress }
      : s,
  )
  const pending = evaluation.ok && evaluation.pending.length ? mergePending(channel.pending, evaluation.pending) : channel.pending
  const previous = lastReadAt(channel)
  const success = evaluation.ok && scripts.some(s => s.id === scriptId)
  return { ...channel, scripts, pending, lastReadAt: success ? Math.max(previous ?? 0, now) : previous }
}

/**
 * After a round of a channel's scripts: any failure increments failStreak,
 * a fully successful round resets it.
 * @param {TdChannel} channel
 * @param {{anyFailed:boolean}} outcome
 * @returns {TdChannel}
 */
export function applyRoundOutcome(channel, { anyFailed }) {
  const failStreak = anyFailed ? channel.failStreak + 1 : 0
  return failStreak === channel.failStreak ? channel : { ...channel, failStreak }
}

/**
 * Combine anchor states from several scripts of one channel: closed wins over
 * open, open wins over unknown.
 * @param {Record<string,'open'|'closed'|'unknown'>[]} maps
 * @returns {Record<string,'open'|'closed'|'unknown'>}
 */
export function mergeAnchorStates(maps) {
  const rank = { unknown: 0, open: 1, closed: 2 }
  /** @type {Record<string,'open'|'closed'|'unknown'>} */
  const out = {}
  for (const m of maps) {
    for (const [k, v] of Object.entries(m)) if (!out[k] || rank[v] > rank[out[k]]) out[k] = v
  }
  return out
}
