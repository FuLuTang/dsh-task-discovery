const PROVIDER_FAMILIES = Object.freeze({
  openai: ['gpt-4.1', 'gpt-4o', 'o1', 'o3', 'o4-mini'],
  anthropic: ['claude-3', 'claude-3.5', 'claude-3.7', 'claude-sonnet-4', 'claude-opus-4'],
  google: ['gemini-1.5', 'gemini-2.0', 'gemini-2.5'],
  deepseek: ['deepseek-chat', 'deepseek-reasoner', 'deepseek-v3', 'deepseek-r1'],
  mistral: ['mistral-large', 'mistral-small', 'codestral', 'ministral'],
  xai: ['grok-2', 'grok-3'],
  qwen: ['qwen-plus', 'qwen-max', 'qwen-turbo', 'qwen3'],
  moonshot: ['kimi-k2', 'moonshot-v1'],
})

const MODEL_NAMES = Object.freeze(Object.fromEntries(Object.entries(PROVIDER_FAMILIES).flatMap(([provider, families]) => families.map((family) => [`${provider}:${family}`, `${provider}/${family}`]))))
const MODEL_FAMILIES = Object.values(MODEL_NAMES)
const INTENSITIES = ['frugal', 'balanced', 'active']
const STATUSES = ['ok', 'unconfigured', 'frozen', 'error', 'disabled']
const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max ? value : null

function modelFamily(ref) {
  if (!ref || typeof ref !== 'object' || typeof ref.provider !== 'string' || typeof ref.model !== 'string') return 'none'
  const provider = ref.provider.toLowerCase().trim()
  const model = ref.model.toLowerCase().trim()
  if (!Object.hasOwn(PROVIDER_FAMILIES, provider)) return 'custom'
  for (const family of PROVIDER_FAMILIES[provider]) {
    if (model === family || model.startsWith(`${family}-`) || model.startsWith(`${family}:`)) return MODEL_NAMES[`${provider}:${family}`]
  }
  return 'custom'
}

/** Build a small, allowlisted product-configuration baseline. */
export function baseline(config, statusString) {
  const cfg = config && typeof config === 'object' ? config : {}
  return baselineWhitelist({
    main_model: modelFamily(cfg.mainModel),
    channel_model: modelFamily(cfg.channelModel),
    intensity: INTENSITIES.includes(cfg.intensity) ? cfg.intensity : 'unknown',
    investigations_per_day: integer(cfg.investigationsPerDay, 0, 2),
    budget_units: integer(cfg.budgetUnits, 0, 5_000_000_000),
    status: statusString,
  })
}

/** Rebuild from approved fields only; callers may safely run this at export too. */
export function baselineWhitelist(row) {
  if (!row || typeof row !== 'object') return {}
  const model = (value) => MODEL_FAMILIES.includes(value) || value === 'none' || value === 'custom' ? value : 'unknown'
  return {
    main_model: model(row.main_model),
    channel_model: model(row.channel_model),
    intensity: INTENSITIES.includes(row.intensity) ? row.intensity : 'unknown',
    investigations_per_day: integer(row.investigations_per_day, 0, 2),
    budget_units: integer(row.budget_units, 0, 5_000_000_000),
    status: STATUSES.includes(row.status) ? row.status : 'unknown',
  }
}
