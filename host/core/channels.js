// Channel construction and validation of the editable fields
// (CONTRACT section 4: name icon instructions scripts tools shell passEnv
// writablePaths model minWakeIntervalMin enabled).

import { posix, win32 } from 'node:path'
import { isNonEmptyString, isPlainObject } from './util.js'
import { isValidIcon } from './events.js'

/** @typedef {import('./types.js').TdChannel} TdChannel */
/** @typedef {import('./types.js').TdScript} TdScript */

export const CONVERSATION_CHANNEL_ID = 'conversation'
export const MACHINE_CHANNEL_ID = 'machine'
export const EDITABLE_CHANNEL_FIELDS = /** @type {const} */ ([
  'name', 'icon', 'instructions', 'howToUse', 'scripts', 'tools', 'shell', 'passEnv', 'writablePaths', 'model', 'minWakeIntervalMin', 'enabled',
])
export const CHANNEL_LIMITS = Object.freeze({
  name: 80,
  instructions: 20_000,
  howToUse: 300,
  scripts: 20,
  argv: 64,
  argLength: 4096,
  scriptDescription: 2000,
  tools: 100,
  passEnv: 50,
  writablePaths: 50,
  pathLength: 4096,
  maxWakeIntervalMin: 7 * 24 * 60,
  maxTimeoutSec: 600,
})

const SCRIPT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/
const TOOL_RE = /^[A-Za-z0-9_.:-]{1,128}$/
const ENV_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/
export const DEFAULT_CHANNEL_ICON = 'radar'

/**
 * @typedef {{field:string, reason:string}} FieldError
 */

/**
 * Validate one script definition; runtime fields come from `previous` when the
 * id matches and argv/mode are unchanged.
 * @param {unknown} raw
 * @param {number} index
 * @param {TdScript|undefined} previous
 * @param {() => string} newScriptId
 * @returns {{ok:true, script:TdScript} | {ok:false, error:FieldError}}
 */
function validateScript(raw, index, previous, newScriptId) {
  const err = (/** @type {string} */ reason) => ({ ok: /** @type {const} */ (false), error: { field: `scripts[${index}]`, reason } })
  if (!isPlainObject(raw)) return err('must be an object')
  const { id, argv, mode = 'json', description = '', timeoutSec = 60 } = /** @type {any} */ (raw)
  if (id !== undefined && (typeof id !== 'string' || !SCRIPT_ID_RE.test(id))) return err('id must match [A-Za-z0-9_-]{1,64}')
  if (!Array.isArray(argv) || argv.length === 0 || argv.length > CHANNEL_LIMITS.argv) return err(`argv must be a non-empty array of at most ${CHANNEL_LIMITS.argv} strings`)
  if (!argv.every((a) => typeof a === 'string' && a.length <= CHANNEL_LIMITS.argLength) || !isNonEmptyString(argv[0])) return err('argv entries must be strings; argv[0] non-empty')
  if (mode !== 'json' && mode !== 'snapshot') return err('mode must be json or snapshot')
  if (typeof description !== 'string' || description.length > CHANNEL_LIMITS.scriptDescription) return err('description must be a string')
  if (!Number.isInteger(timeoutSec) || timeoutSec < 1 || timeoutSec > CHANNEL_LIMITS.maxTimeoutSec) return err(`timeoutSec must be an integer between 1 and ${CHANNEL_LIMITS.maxTimeoutSec}`)
  const sameProgram = previous && previous.mode === mode && JSON.stringify(previous.argv) === JSON.stringify(argv)
  return {
    ok: true,
    script: {
      id: id ?? newScriptId(),
      argv: [...argv],
      mode,
      description,
      timeoutSec,
      progress: sameProgram ? previous.progress : null,
      lastRunAt: previous ? previous.lastRunAt : null,
      lastError: sameProgram ? previous.lastError : null,
    },
  }
}

/**
 * Validate a (partial) set of editable channel fields.
 * @param {unknown} body
 * @param {{partial:boolean, existing?:TdChannel|null, newScriptId:() => string}} opts
 * @returns {{ok:true, fields:Partial<TdChannel>} | {ok:false, errors:FieldError[]}}
 */
export function validateChannelFields(body, { partial, existing = null, newScriptId }) {
  if (!isPlainObject(body)) return { ok: false, errors: [{ field: '', reason: 'body must be an object' }] }
  /** @type {FieldError[]} */
  const errors = []
  /** @type {any} */
  const fields = {}
  const editable = /** @type {readonly string[]} */ (EDITABLE_CHANNEL_FIELDS)
  for (const key of Object.keys(body)) if (!editable.includes(key)) errors.push({ field: key, reason: 'not an editable field' })
  const has = (/** @type {string} */ k) => Object.hasOwn(body, k)
  const v = /** @type {any} */ (body)

  if (has('name') || !partial) {
    if (!isNonEmptyString(v.name) || v.name.length > CHANNEL_LIMITS.name) errors.push({ field: 'name', reason: `required string of at most ${CHANNEL_LIMITS.name} chars` })
    else fields.name = v.name.trim()
  }
  if (has('icon')) {
    // Built-in icon name or any emoji; unknown values fall back at display time.
    if (!isValidIcon(v.icon)) errors.push({ field: 'icon', reason: 'must be a built-in icon name or an emoji' })
    else fields.icon = v.icon.trim()
  }
  if (has('instructions')) {
    if (typeof v.instructions !== 'string' || v.instructions.length > CHANNEL_LIMITS.instructions) errors.push({ field: 'instructions', reason: 'must be a string' })
    else fields.instructions = v.instructions
  }
  if (has('howToUse')) {
    if (typeof v.howToUse !== 'string' || v.howToUse.length > CHANNEL_LIMITS.howToUse) errors.push({ field: 'howToUse', reason: `must be a string of at most ${CHANNEL_LIMITS.howToUse} characters` })
    else fields.howToUse = v.howToUse.replace(/\s+/g, ' ').trim()
  }
  if (has('scripts')) {
    if (existing?.builtin === 'conversation' && Array.isArray(v.scripts) && v.scripts.length > 0) {
      errors.push({ field: 'scripts', reason: 'the built-in conversation channel has no external scripts' })
    } else if (!Array.isArray(v.scripts) || v.scripts.length > CHANNEL_LIMITS.scripts) {
      errors.push({ field: 'scripts', reason: `must be an array of at most ${CHANNEL_LIMITS.scripts} scripts` })
    } else {
      const prevById = new Map((existing?.scripts ?? []).map((s) => [s.id, s]))
      /** @type {TdScript[]} */
      const scripts = []
      const ids = new Set()
      v.scripts.forEach((/** @type {unknown} */ raw, /** @type {number} */ i) => {
        const rawId = isPlainObject(raw) && typeof raw.id === 'string' ? raw.id : undefined
        const res = validateScript(raw, i, rawId ? prevById.get(rawId) : undefined, newScriptId)
        if (!res.ok) errors.push(res.error)
        else if (ids.has(res.script.id)) errors.push({ field: `scripts[${i}].id`, reason: 'duplicate script id' })
        else {
          ids.add(res.script.id)
          scripts.push(res.script)
        }
      })
      fields.scripts = scripts
    }
  }
  if (has('tools')) {
    if (v.tools === null) fields.tools = null
    else if (!Array.isArray(v.tools) || v.tools.length > CHANNEL_LIMITS.tools || !v.tools.every((/** @type {unknown} */ t) => typeof t === 'string' && TOOL_RE.test(t))) {
      errors.push({ field: 'tools', reason: 'must be an array of tool names' })
    } else fields.tools = [...new Set(/** @type {string[]} */ (v.tools))]
  }
  if (has('shell')) {
    if (typeof v.shell !== 'boolean') errors.push({ field: 'shell', reason: 'must be a boolean' })
    else fields.shell = v.shell
  }
  if (has('passEnv')) {
    if (!Array.isArray(v.passEnv) || v.passEnv.length > CHANNEL_LIMITS.passEnv || !v.passEnv.every((/** @type {unknown} */ t) => typeof t === 'string' && ENV_RE.test(t))) {
      errors.push({ field: 'passEnv', reason: 'must be an array of environment variable names' })
    } else fields.passEnv = [...new Set(/** @type {string[]} */ (v.passEnv))]
  }
  if (has('writablePaths')) {
    const ok = Array.isArray(v.writablePaths) && v.writablePaths.length <= CHANNEL_LIMITS.writablePaths && v.writablePaths.every(isAbsolutePathString)
    if (!ok) errors.push({ field: 'writablePaths', reason: `must be an array of at most ${CHANNEL_LIMITS.writablePaths} absolute paths` })
    else fields.writablePaths = [...new Set(/** @type {string[]} */ (v.writablePaths))]
  }
  if (has('model')) {
    if (v.model === null) fields.model = null
    else if (!isPlainObject(v.model) || !isNonEmptyString(v.model.provider) || !isNonEmptyString(v.model.model)) {
      errors.push({ field: 'model', reason: 'must be null or {provider, model}' })
    } else fields.model = { provider: v.model.provider.trim(), model: v.model.model.trim() }
  }
  if (has('minWakeIntervalMin')) {
    const n = v.minWakeIntervalMin
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > CHANNEL_LIMITS.maxWakeIntervalMin) {
      errors.push({ field: 'minWakeIntervalMin', reason: `must be a number between 0 and ${CHANNEL_LIMITS.maxWakeIntervalMin}` })
    } else fields.minWakeIntervalMin = n
  }
  if (has('enabled')) {
    if (typeof v.enabled !== 'boolean') errors.push({ field: 'enabled', reason: 'must be a boolean' })
    else fields.enabled = v.enabled
  }
  return errors.length ? { ok: false, errors } : { ok: true, fields }
}

/**
 * Absolute POSIX or Windows path string without NUL bytes.
 * @param {unknown} p
 */
export function isAbsolutePathString(p) {
  return typeof p === 'string' && p.length > 0 && p.length <= CHANNEL_LIMITS.pathLength && !p.includes('\0') && (posix.isAbsolute(p) || win32.isAbsolute(p) && /^([A-Za-z]:[\\/]|\\\\)/.test(p))
}

/**
 * Build a new channel from validated fields.
 * @param {{id:string, fields:Partial<TdChannel>, now:number}} args
 * @returns {TdChannel}
 */
export function newChannel({ id, fields, now }) {
  return {
    id,
    name: fields.name ?? 'Channel',
    icon: fields.icon ?? DEFAULT_CHANNEL_ICON,
    instructions: fields.instructions ?? '',
    howToUse: fields.howToUse ?? '',
    scripts: fields.scripts ?? [],
    tools: fields.tools === undefined ? null : fields.tools,
    shell: fields.shell ?? false,
    passEnv: fields.passEnv ?? [],
    writablePaths: fields.writablePaths ?? [],
    model: fields.model ?? null,
    minWakeIntervalMin: fields.minWakeIntervalMin ?? 0,
    enabled: fields.enabled ?? true,
    deleted: false,
    builtin: null,
    // Who last switched the channel on or off: 'user' (admin page) or 'agent' (main agent tool); td_channel_upsert keeps a user switch outside the user's turns.
    enabledBy: null,
    // The channel's conversation (an ordinary session in the plugin workspace) and the title it was created with.
    sessionId: null,
    sessionTitle: null,
    // The conversation that last reported its picture of the source (briefOwed); null: owed.
    briefedSessionId: null,
    lastWakeAt: null,
    lastActivityAt: null,
    failStreak: 0,
    pending: [],
    createdAt: now,
  }
}

/**
 * The built-in conversation channel (enabled by default). Its minimum wake
 * interval comes from config.conversationWakeHours, not from the record.
 * @param {number} now
 * @returns {TdChannel}
 */
export function builtinConversationChannel(now) {
  return {
    // Empty whitelist: only the plugin's own tools (the conversation readers).
    ...newChannel({ id: CONVERSATION_CHANNEL_ID, fields: { name: 'Conversations', icon: 'messages-square', tools: [] }, now }),
    builtin: 'conversation',
  }
}

/** @param {number} now @returns {TdChannel} */
export function builtinMachineChannel(now) {
  return {
    ...newChannel({ id: MACHINE_CHANNEL_ID, fields: { name: 'Local environment', icon: 'square-terminal' }, now }),
    builtin: 'machine',
  }
}

/**
 * Tombstone of a deleted channel: only id and name stay (events and the
 * change log still refer to it); everything else is cleared.
 * @param {TdChannel} ch
 * @param {number} now
 * @returns {TdChannel}
 */
export function channelTombstone(ch, now) {
  return { ...newChannel({ id: ch.id, fields: { name: ch.name, icon: ch.icon }, now: ch.createdAt ?? now }), deleted: true, enabled: false, deletedAt: now }
}

// Old stores only know the latest attempt of each script. Never infer success
// from lastWakeAt or failStreak: either can change after an unrelated failure.
export function lastReadAt(ch) {
  let at = ch.lastReadAt ?? null
  for (const script of ch.scripts) {
    if (script.lastError === null && Number.isFinite(script.lastRunAt) && (at === null || at < script.lastRunAt)) at = script.lastRunAt
  }
  return at
}

/**
 * Public channel view for GET /channels: no `deleted`, `pending` replaced by `pendingCount`.
 * `session` (the conversation's state) is added by the caller that can see DSH.
 * @param {TdChannel} ch
 * @param {{platform?:string, session?:{state:'ok'|'archived'|'missing'|'none'}}} [opts]
 */
export function toChannelView(ch, { platform = process.platform, session } = {}) {
  const { deleted: _deleted, pending, progress: _progress, sessionTitle, ...rest } = /** @type {any} */ (ch)
  /** @type {string[]} */
  const warnings = []
  // Windows process confinement ignores extra writable directories (file tools honor them).
  if (platform === 'win32' && ch.writablePaths.length && ch.scripts.length) warnings.push({ code: 'writable-paths-ignored-by-scripts', message: 'Extra writable directories are ignored for scripts on this platform.' })
  return { ...rest, lastReadAt: lastReadAt(ch), enabledBy: ch.enabledBy ?? null, title: sessionTitle ?? null, session: session ?? { state: ch.sessionId ? 'ok' : 'none' }, pendingCount: pending.length, warnings }
}
