// Run-intensity presets (CONTRACT §2), for the confirmation shown when leaving Custom. Same values
// as host/core/config-schema.js INTENSITY_PRESETS (that module cannot be bundled for the browser:
// its util.js needs node:crypto); test/client-admin-logic.test.js keeps the two equal. The Host
// applies a preset and keeps `intensity` in step with the six values.

/** The six keys a preset owns, in display order. */
export const INTENSITY_KEYS = Object.freeze([
  'scriptIntervalMin', 'quietWakeHours', 'conversationWakeHours', 'feedbackWakeHours', 'discoveryIntervalDays', 'budgetDaily',
])

export const PRESETS = Object.freeze({
  frugal: Object.freeze({ scriptIntervalMin: 120, quietWakeHours: 12, conversationWakeHours: 12, feedbackWakeHours: 12, discoveryIntervalDays: 7, budgetDaily: 120 }),
  balanced: Object.freeze({ scriptIntervalMin: 60, quietWakeHours: 6, conversationWakeHours: 6, feedbackWakeHours: 6, discoveryIntervalDays: 3, budgetDaily: 300 }),
  active: Object.freeze({ scriptIntervalMin: 30, quietWakeHours: 3, conversationWakeHours: 2, feedbackWakeHours: 2, discoveryIntervalDays: 1, budgetDaily: 800 }),
})

/** Keys a preset also sets but that are not run timings (host INTENSITY_EXTRA_KEYS / _PRESETS). */
export const INTENSITY_EXTRA_KEYS = Object.freeze(['investigationsPerDay'])

export const EXTRA_PRESETS = Object.freeze({
  frugal: Object.freeze({ investigationsPerDay: 1 }),
  balanced: Object.freeze({ investigationsPerDay: 1 }),
  active: Object.freeze({ investigationsPerDay: 2 }),
})

/** Every key a preset writes, in display order. */
export const PRESET_FIELDS = Object.freeze([...INTENSITY_KEYS, ...INTENSITY_EXTRA_KEYS])

export const INTENSITIES = Object.freeze(['frugal', 'balanced', 'active', 'custom'])

/**
 * The values a preset would overwrite, for the confirmation shown when leaving Custom.
 * @returns {{key:string, from:number, to:number}[]} only keys whose value changes, in display order
 */
export function presetChanges(config, name) {
  const preset = PRESETS[name] ? { ...PRESETS[name], ...EXTRA_PRESETS[name] } : null
  if (!preset) return []
  return PRESET_FIELDS
    .filter(key => config?.[key] !== preset[key])
    .map(key => ({ key, from: config?.[key], to: preset[key] }))
}
