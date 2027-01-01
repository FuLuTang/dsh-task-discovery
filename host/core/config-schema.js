// Config defaults, per-key validation and the "is it configured" computation
// (CONTRACT section 2 config table, section 4 problems).

import { isPlainObject, isNonEmptyString } from './util.js'
import { DEFAULT_BUDGET } from './budget.js'
import { MAX_SLOW_PERIODS, SLOW_DEFAULTS, SLOW_FACTORS } from './slow-defaults.js'

/** @typedef {import('./types.js').TdConfig} TdConfig */
/** @typedef {import('./types.js').Problem} Problem */
/** @typedef {import('./types.js').PluginState} PluginState */
/** @typedef {import('./types.js').TdModelRef} TdModelRef */

/** @type {Readonly<TdConfig>} */
export const DEFAULT_CONFIG = Object.freeze({
  ...SLOW_DEFAULTS,
  enabled: true,
  mainModel: null,
  channelModel: null,
  intensity: 'balanced',
  scriptIntervalMin: 60,
  quietWakeHours: 6,
  conversationWakeHours: 6,
  feedbackWakeHours: 6,
  discoveryIntervalDays: 3,
  budgetUnits: DEFAULT_BUDGET,
  timeZone: null,
  idleCompactMin: 50,
  compactMinTokens: 8000,
  compactMinPercent: 40,
  userActiveWindowMin: 15,
  maxItems: 3,
  listCap: 6,
  scriptConcurrency: 4,
  agentConcurrency: 2,
  guardCalls: 100,
  guardMin: 40,
  investigationsPerDay: 1,
  outputLanguage: 'auto',
  debug: false,
  telemetryLevel: 2,
  telemetryUserSet: false,
  paceOverrides: Object.freeze([]),
})

/** Interval keys owned by intensity presets. */
export const INTENSITY_KEYS = /** @type {const} */ ([
  'scriptIntervalMin', 'quietWakeHours', 'conversationWakeHours', 'feedbackWakeHours', 'discoveryIntervalDays',
])

/** @type {Readonly<Record<'frugal'|'balanced'|'active', Readonly<Pick<TdConfig, typeof INTENSITY_KEYS[number]>>>>} */
export const INTENSITY_PRESETS = Object.freeze({
  frugal: Object.freeze({ scriptIntervalMin: 120, quietWakeHours: 12, conversationWakeHours: 12, feedbackWakeHours: 12, discoveryIntervalDays: 7 }),
  balanced: Object.freeze({ scriptIntervalMin: 60, quietWakeHours: 6, conversationWakeHours: 6, feedbackWakeHours: 6, discoveryIntervalDays: 3 }),
  active: Object.freeze({ scriptIntervalMin: 30, quietWakeHours: 3, conversationWakeHours: 2, feedbackWakeHours: 2, discoveryIntervalDays: 1 }),
})

/**
 * Keys that also follow the intensity presets but are kept out of
 * INTENSITY_KEYS. A preset writes them.
 */
export const INTENSITY_EXTRA_KEYS = /** @type {const} */ (['investigationsPerDay'])

/** @type {Readonly<Record<'frugal'|'balanced'|'active', Readonly<Pick<TdConfig, typeof INTENSITY_EXTRA_KEYS[number]>>>>} */
export const INTENSITY_EXTRA_PRESETS = Object.freeze({
  frugal: Object.freeze({ investigationsPerDay: 1 }),
  balanced: Object.freeze({ investigationsPerDay: 1 }),
  active: Object.freeze({ investigationsPerDay: 2 }),
})

/** Pace fields whose automatic schedule can be explicitly overridden in settings. */
export const PACE_OVERRIDE_KEYS = Object.freeze([...INTENSITY_KEYS, ...INTENSITY_EXTRA_KEYS])

/**
 * @typedef {{kind:'boolean'}
 *   | {kind:'model'|'zone'|'slow-factor'|'slow-periods'|'pace-overrides'}
 *   | {kind:'enum', values: readonly string[]}
 *   | {kind:'number', min:number, max:number, integer:boolean}} KeySpec
 */

/** @param {number} min @param {number} max @param {boolean} [integer] @returns {KeySpec} */
const num = (min, max, integer = true) => ({ kind: 'number', min, max, integer })

/** @type {Readonly<Record<keyof TdConfig, KeySpec>>} */
export const CONFIG_SPEC = Object.freeze({
  slowEnabled: { kind: 'boolean' },
  slowFactor: { kind: 'slow-factor' },
  slowTimeZone: { kind: 'zone' },
  slowPeriods: { kind: 'slow-periods' },
  enabled: { kind: 'boolean' },
  mainModel: { kind: 'model' },
  channelModel: { kind: 'model' },
  intensity: { kind: 'enum', values: ['frugal', 'balanced', 'active'] },
  scriptIntervalMin: num(5, 24 * 60),
  quietWakeHours: num(1, 24 * 7),
  conversationWakeHours: num(0, 24 * 7),
  feedbackWakeHours: num(0, 24 * 7),
  discoveryIntervalDays: num(0, 365),
  budgetUnits: num(0, 5_000_000_000),
  timeZone: { kind: 'zone' },
  idleCompactMin: num(5, 24 * 60),
  compactMinTokens: num(0, 10_000_000),
  compactMinPercent: num(10, 80),
  userActiveWindowMin: num(0, 24 * 60),
  maxItems: num(1, 10),
  listCap: num(1, 200),
  scriptConcurrency: num(1, 32),
  agentConcurrency: num(1, 16),
  guardCalls: num(1, 10_000),
  guardMin: num(1, 24 * 60),
  investigationsPerDay: num(0, 2),
  outputLanguage: { kind: 'enum', values: ['auto', 'zh', 'en', 'de', 'es', 'fr', 'ja', 'pt', 'ru'] },
  debug: { kind: 'boolean' },
  telemetryLevel: { kind: 'number', min: 1, max: 3, integer: true },
  telemetryUserSet: { kind: 'boolean' },
  paceOverrides: { kind: 'pace-overrides' },
})

export const CONFIG_KEYS = /** @type {(keyof TdConfig)[]} */ (Object.keys(CONFIG_SPEC))

/**
 * Validate one value against its key spec.
 * @param {string} key
 * @param {unknown} value
 * @returns {{ok:true, value:any} | {ok:false, reason:string}}
 */
export function validateConfigValue(key, value) {
  const spec = /** @type {Record<string, KeySpec>} */ (CONFIG_SPEC)[key]
  if (!spec) return { ok: false, reason: 'unknown key' }
  switch (spec.kind) {
    case 'slow-factor':
      return typeof value === 'number' && SLOW_FACTORS.includes(value)
        ? { ok: true, value } : { ok: false, reason: 'expected 4, 2 or 1.25' }
    case 'slow-periods': {
      if (!Array.isArray(value) || !value.length || value.length > MAX_SLOW_PERIODS) return { ok: false, reason: `expected 1–${MAX_SLOW_PERIODS} periods` }
      const periods = []
      for (const period of value) {
        if (!isPlainObject(period)) return { ok: false, reason: 'expected a period object' }
        const { days, startMin, endMin } = period
        if (!Array.isArray(days) || !days.length || days.length !== new Set(days).size || !days.every(d => Number.isInteger(d) && d >= 1 && d <= 7)) {
          return { ok: false, reason: 'expected distinct weekdays 1–7' }
        }
        if (!Number.isInteger(startMin) || !Number.isInteger(endMin) || startMin < 0 || startMin >= endMin || endMin > 1440) {
          return { ok: false, reason: 'expected minutes 0 <= startMin < endMin <= 1440' }
        }
        periods.push({ days: [...days], startMin, endMin })
      }
      return { ok: true, value: periods }
    }
    case 'zone':
      if (value === null && key === 'timeZone') return { ok: true, value }
      if (typeof value === 'string' && /^[A-Za-z]/.test(value)) {
        try { return { ok: true, value: new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone } } catch {}
      }
      return { ok: false, reason: 'expected an IANA time zone' }
    case 'boolean':
      return typeof value === 'boolean' ? { ok: true, value } : { ok: false, reason: 'must be a boolean' }
    case 'enum':
      return typeof value === 'string' && spec.values.includes(value)
        ? { ok: true, value }
        : { ok: false, reason: `must be one of ${spec.values.join(', ')}` }
    case 'model': {
      if (value === null) return { ok: true, value: null }
      if (!isPlainObject(value)) return { ok: false, reason: 'must be null or {provider, model}' }
      const { provider, model, reasoningEffort } = /** @type {any} */ (value)
      if (!isNonEmptyString(provider) || !isNonEmptyString(model)) {
        return { ok: false, reason: 'provider and model must be non-empty strings' }
      }
      if (provider.length > 200 || model.length > 200) return { ok: false, reason: 'provider/model too long' }
      if (reasoningEffort !== undefined && !isNonEmptyString(reasoningEffort)) return { ok: false, reason: 'reasoningEffort must be a non-empty string' }
      return { ok: true, value: { provider: provider.trim(), model: model.trim(), ...(reasoningEffort === undefined ? {} : { reasoningEffort }) } }
    }
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return { ok: false, reason: 'must be a finite number' }
      if (spec.integer && !Number.isInteger(value)) return { ok: false, reason: 'must be an integer' }
      if (value < spec.min || value > spec.max) {
        return { ok: false, reason: `must be between ${spec.min} and ${spec.max}` }
      }
      return { ok: true, value }
    }
    case 'pace-overrides':
      return Array.isArray(value) && value.every(key => typeof key === 'string' && PACE_OVERRIDE_KEYS.includes(key))
        ? { ok: true, value: [...new Set(value)] }
        : { ok: false, reason: 'must be an array of pace field names' }
  }
  /* c8 ignore next */
  return { ok: false, reason: 'unsupported spec' }
}

/**
 * Validate a partial update against the current config. Any invalid or
 * unknown key rejects the whole patch.
 *
 * Intensity rules (CONTRACT section 2): switching a preset writes its interval
 * values and investigationsPerDay, while preserving the separately chosen budget.
 * @param {unknown} patch
 * @param {TdConfig} current
 * @param {{actor?:'ui'|'main-agent'|'system'}} [meta]
 * @returns {{ok:true, config:TdConfig, changed:(keyof TdConfig)[]} | {ok:false, errors:{key:string, reason:string}[]}}
 */
export function applyConfigPatch(patch, current, { actor = 'ui' } = {}) {
  if (!isPlainObject(patch)) return { ok: false, errors: [{ key: '', reason: 'patch must be an object' }] }
  const restorePaceKey = patch.restorePace
  if (Object.hasOwn(patch, 'restorePace') && (actor !== 'ui' || typeof restorePaceKey !== 'string' || !PACE_OVERRIDE_KEYS.includes(restorePaceKey))) {
    return { ok: false, errors: [{ key: 'restorePace', reason: 'must name one pacing field and can only be used from the settings UI' }] }
  }
  /** @type {{key:string, reason:string}[]} */
  const errors = []
  /** @type {Record<string, unknown>} */
  const values = {}
  const explicitPaceKeys = []
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'restorePace') continue
    if (key === 'paceOverrides' && actor !== 'system') {
      errors.push({ key, reason: 'is managed by the settings service' })
      continue
    }
    if (key === 'telemetryLevel' && actor !== 'ui') {
      errors.push({ key, reason: 'can only be changed from the settings UI' })
      continue
    }
    if (key === 'telemetryUserSet') {
      errors.push({ key, reason: 'is managed by the settings service' })
      continue
    }
    const res = validateConfigValue(key, value)
    if (!res.ok) errors.push({ key, reason: res.reason })
    else {
      values[key] = res.value
      if (actor === 'ui' && PACE_OVERRIDE_KEYS.includes(key)) explicitPaceKeys.push(key)
    }
  }
  if (errors.length) return { ok: false, errors }

  const presetName = /** @type {string|undefined} */ (values.intensity)
  const preset = presetName ? INTENSITY_PRESETS[/** @type {'frugal'|'balanced'|'active'} */ (presetName)] : null
  if (preset) Object.assign(values, preset, INTENSITY_EXTRA_PRESETS[/** @type {'frugal'|'balanced'|'active'} */ (presetName)])

  /** @type {any} */
  const next = { ...current }
  next.paceOverrides = Array.isArray(current.paceOverrides) ? [...current.paceOverrides] : []
  /** @type {(keyof TdConfig)[]} */
  const changed = []
  const set = (/** @type {string} */ key, /** @type {unknown} */ value) => {
    if (JSON.stringify(next[key]) !== JSON.stringify(value)) {
      next[key] = value
      changed.push(/** @type {keyof TdConfig} */ (key))
    }
  }
  for (const [key, value] of Object.entries(values)) set(key, value)
  if (preset) {
    if (next.paceOverrides.length) changed.push('paceOverrides')
    next.paceOverrides = []
  } else if (explicitPaceKeys.length) {
    const overrides = new Set(next.paceOverrides)
    for (const key of explicitPaceKeys) overrides.add(key)
    const updated = [...overrides].filter(key => PACE_OVERRIDE_KEYS.includes(key))
    if (JSON.stringify(updated) !== JSON.stringify(next.paceOverrides)) changed.push('paceOverrides')
    next.paceOverrides = updated
  }
  if (typeof restorePaceKey === 'string') {
    const presetValue = INTENSITY_PRESETS[next.intensity]?.[restorePaceKey] ?? INTENSITY_EXTRA_PRESETS[next.intensity]?.[restorePaceKey]
    if (presetValue !== undefined) set(restorePaceKey, presetValue)
    const updated = next.paceOverrides.filter(key => key !== restorePaceKey)
    if (updated.length !== next.paceOverrides.length) changed.push('paceOverrides')
    next.paceOverrides = updated
  }
  return { ok: true, config: next, changed }
}

/**
 * Normalize stored config: fill defaults, drop unknown keys, and replace
 * invalid values with defaults (reported in `dropped`).
 * @param {unknown} raw
 * @returns {{config:TdConfig, dropped:{key:string, reason:string}[]}}
 */
export function normalizeConfig(raw) {
  /** @type {any} */
  const config = { ...DEFAULT_CONFIG }
  /** @type {{key:string, reason:string}[]} */
  const dropped = []
  if (isPlainObject(raw)) {
    for (const [key, value] of Object.entries(raw)) {
      if (key === 'budgetDaily' && Number.isInteger(value) && value >= 0 && value <= 100_000) {
        // Preserve the fraction of the old 300-call default, not an exact token cost.
        if (!Object.hasOwn(raw, 'budgetUnits')) config.budgetUnits = Math.round(DEFAULT_BUDGET * value / 300)
        continue
      }
      const res = key === 'intensity' && value === 'custom'
        ? { ok: true, value: 'balanced' }
        : validateConfigValue(key, value)
      if (res.ok) config[key] = res.value
      else dropped.push({ key, reason: res.reason })
    }
  } else if (raw !== undefined && raw !== null) {
    dropped.push({ key: '', reason: 'stored config is not an object' })
  }
  // The marker is service-owned. Legacy records can only reveal deviations from the preset.
  const presetValues = { ...INTENSITY_PRESETS[config.intensity], ...INTENSITY_EXTRA_PRESETS[config.intensity] }
  if (isPlainObject(raw) && Array.isArray(raw.paceOverrides)) {
    config.paceOverrides = raw.paceOverrides.filter(key => PACE_OVERRIDE_KEYS.includes(key))
  } else {
    config.paceOverrides = PACE_OVERRIDE_KEYS.filter(key => isPlainObject(raw) && Object.hasOwn(raw, key) && raw[key] !== presetValues[key])
  }
  // A key added later takes its preset's value when the stored config follows a preset.
  const extra = /** @type {Record<string, any>} */ (INTENSITY_EXTRA_PRESETS)[config.intensity]
  if (extra) for (const k of INTENSITY_EXTRA_KEYS) if (!isPlainObject(raw) || !Object.hasOwn(raw, k)) config[k] = extra[k]
  return { config, dropped }
}

/** @param {TdConfig} config @param {ConfigFacts} facts @returns {Problem[]} */
export function modelProblems(config, { modelAvailable, channels = [] }) {
  if (!modelAvailable) return []
  /** @type {[string, TdModelRef|null][]} */
  const refs = [['main', config.mainModel], ['channel', config.channelModel]]
  for (const ch of channels) if (ch.enabled && !ch.deleted && ch.model) refs.push([`channel ${ch.id}`, ch.model])
  /** @type {Problem[]} */
  const problems = []
  for (const [label, ref] of refs) {
    if (!ref || modelAvailable(ref)) continue
    const { provider, model, reasoningEffort } = ref
    if (reasoningEffort && modelAvailable({ provider, model })) {
      problems.push({ code: 'model-unavailable', reasoningEffort, message: `The ${label} model ${provider}/${model} does not support reasoning effort ${reasoningEffort}.` })
    } else problems.push({ code: 'model-unavailable', message: `The ${label} model ${provider}/${model} is not available.` })
  }
  return problems
}

/**
 * External facts that the pure computation cannot know.
 * @typedef {object} ConfigFacts
 * @property {((ref:TdModelRef)=>boolean)|null} [modelAvailable] null/undefined = unknown, treated as available
 * @property {readonly import('./types.js').TdChannel[]} [channels]
 * @property {boolean|null} [sandboxAvailable] null = unknown
 * @property {boolean} [needsSandbox] true when an enabled channel has scripts
 * @property {string|null} [sandboxEnforcement] 'full', 'partial', ... (null = unknown)
 * @property {boolean} [presetFailed]
 * @property {string|null} [presetError]
 * @property {boolean} [storeFailed]
 * @property {string|null} [storeError]
 * @property {string|null} [fatalError] apply()-level failure
 * @property {'ok'|'never-created'|'archived'|'workspace-missing'|'log-missing'|null} [mainState] binding of the main conversation (null = unknown)
 */

/** Problem messages for a missing main conversation, by binding state. */
export const MAIN_MISSING_MESSAGES = Object.freeze({
  'never-created': 'Create the main conversation to start the plugin.',
  archived: 'The main conversation was archived. Unarchive it, or create a new one.',
  'workspace-missing': "The main conversation's workspace was removed. Create a new main conversation.",
  'log-missing': "The main conversation's log no longer exists. Create a new main conversation.",
})

/**
 * Compute the plugin state and its problems.
 *
 * Precedence: store/fatal failure -> 'error'; master switch off -> 'disabled';
 * missing models -> 'unconfigured'; unavailable model / preset failure -> 'error'.
 * A missing sandbox is reported as a problem but does not change the state,
 * because only script channels are affected (PLAN section 16, assumption 4).
 * @param {TdConfig} config
 * @param {ConfigFacts} [facts]
 * @returns {{state:PluginState, problems:Problem[]}}
 */
export function computeConfigState(config, facts = {}) {
  /** @type {Problem[]} */
  const problems = []
  if (facts.storeFailed || facts.fatalError) {
    if (facts.storeFailed) problems.push({ code: 'store-failed', message: facts.storeError || 'Plugin storage could not be loaded.' })
    if (facts.fatalError) problems.push({ code: 'store-failed', message: facts.fatalError })
    return { state: 'error', problems }
  }
  if (!config.enabled) return { state: 'disabled', problems: [] }

  if (!config.mainModel) problems.push({ code: 'no-main-model', message: 'Select a model for the main agent.' })
  if (!config.channelModel) problems.push({ code: 'no-channel-model', message: 'Select a model for channel agents.' })
  if (facts.mainState && facts.mainState !== 'ok') {
    problems.push({ code: 'main-missing', message: MAIN_MISSING_MESSAGES[facts.mainState] ?? 'The main conversation is missing.', reason: facts.mainState })
  }
  if (problems.length) return { state: 'unconfigured', problems }

  problems.push(...modelProblems(config, facts))
  if (facts.presetFailed) {
    problems.push({ code: 'preset-failed', message: facts.presetError || 'Agent presets could not be registered.' })
  }
  const state = problems.length ? 'error' : 'ok'
  if (facts.needsSandbox && facts.sandboxAvailable === false) {
    problems.push({ code: 'sandbox-unavailable', message: 'The sandbox is unavailable; channel scripts will not run.' })
  } else if (facts.needsSandbox && facts.sandboxEnforcement && facts.sandboxEnforcement !== 'full') {
    problems.push({ code: 'sandbox-partial', message: `The sandbox enforcement on this machine is "${facts.sandboxEnforcement}": channel scripts are only partly confined.` })
  }
  return { state, problems }
}

/**
 * True when the plugin may wake agents (channel conversations, the main agent,
 * compaction): state ok — main conversation valid, models chosen and available.
 * @param {PluginState} state
 */
export function isOperational(state) {
  return state === 'ok'
}

/** Problems that do not stop script rounds: the models are not available, or the sandbox is partial or missing (scripts then fail on their own). */
const SCRIPT_ROUND_TOLERATED = new Set(['model-unavailable', 'sandbox-unavailable', 'sandbox-partial'])

/**
 * True when script rounds run (scripts, the conversation probe, anchor
 * bookkeeping): the plugin is ok, or its only trouble is that a chosen model
 * is not available — then the zero-model work goes on, its findings wait in
 * the channels' queues, and the turns that need a model wait until the model
 * is back. A missing main conversation (unconfigured) freezes everything.
 * @param {PluginState} state
 * @param {{code:string}[]} problems
 */
export function runsScriptRounds(state, problems) {
  if (state === 'ok') return true
  return state === 'error' && problems.some((p) => p.code === 'model-unavailable') && problems.every((p) => SCRIPT_ROUND_TOLERATED.has(p.code))
}
