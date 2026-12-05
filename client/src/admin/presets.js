// Run-intensity presets (CONTRACT §2). Pure: covered by test/client-admin-logic.test.js.

/** The six keys a preset owns, in display order. */
export const INTENSITY_KEYS = Object.freeze([
  'scriptIntervalMin', 'quietWakeHours', 'conversationWakeHours', 'feedbackWakeHours', 'discoveryIntervalDays', 'budgetDaily',
])

export const PRESETS = Object.freeze({
  frugal: Object.freeze({ scriptIntervalMin: 120, quietWakeHours: 12, conversationWakeHours: 12, feedbackWakeHours: 12, discoveryIntervalDays: 7, budgetDaily: 120 }),
  balanced: Object.freeze({ scriptIntervalMin: 60, quietWakeHours: 6, conversationWakeHours: 6, feedbackWakeHours: 6, discoveryIntervalDays: 3, budgetDaily: 300 }),
  active: Object.freeze({ scriptIntervalMin: 30, quietWakeHours: 3, conversationWakeHours: 2, feedbackWakeHours: 2, discoveryIntervalDays: 1, budgetDaily: 800 }),
})

export const INTENSITIES = Object.freeze(['frugal', 'balanced', 'active', 'custom'])

/** Preset whose six values all equal the config's, or 'custom'. */
export function matchPreset(config) {
  for (const [name, values] of Object.entries(PRESETS)) {
    if (INTENSITY_KEYS.every(key => config?.[key] === values[key])) return name
  }
  return 'custom'
}

/**
 * The intensity to show: the stored one when valid, otherwise inferred from the values.
 * A stored preset whose values no longer match is shown as custom (the Host should have
 * switched it already; this keeps the UI honest if it did not).
 */
export function displayIntensity(config) {
  const stored = config?.intensity
  if (stored === 'custom') return 'custom'
  if (stored in PRESETS) return matchPreset(config) === stored ? stored : 'custom'
  return matchPreset(config)
}

/**
 * Apply a patch the way the Host does (CONTRACT §2 update rule), for optimistic display.
 * @param {object} config - current full config.
 * @param {object} patch
 * @returns {object} next config
 */
export function applyLocalPatch(config, patch) {
  const next = { ...config, ...patch }
  if (typeof patch.intensity === 'string' && patch.intensity in PRESETS) {
    Object.assign(next, PRESETS[patch.intensity])
  } else if (!('intensity' in patch) && INTENSITY_KEYS.some(key => key in patch)) {
    next.intensity = 'custom'
  }
  return next
}

/**
 * The values a preset would overwrite, for the confirmation shown when leaving Custom.
 * @returns {{key:string, from:number, to:number}[]} only keys whose value changes, in display order
 */
export function presetChanges(config, name) {
  const preset = PRESETS[name]
  if (!preset) return []
  return INTENSITY_KEYS
    .filter(key => config?.[key] !== preset[key])
    .map(key => ({ key, from: config?.[key], to: preset[key] }))
}
