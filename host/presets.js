// The two agent presets this plugin registers in code (PLAN section 6):
// definitions are pure; the manager registers them with ctx.agentPresets,
// re-registers when the channel model (their summarization model) changes,
// and unregisters on stop. Duplicate ids throw in DSH, so every registration
// is undone before the next one. A preset that registered but cannot be
// activated is marked `broken` in the registry list, checked a little later.

export const MAIN_PRESET_ID = 'task-discovery-main'
export const CHANNEL_PRESET_ID = 'task-discovery-channel'

const IS_WIN = process.platform === 'win32'
/** Delay before the registry list is checked for a broken preset (activation happens after registration). */
const AUDIT_DELAY_MS = 5_000

/**
 * Automatic-compaction threshold of channel conversations, as a fraction of the
 * model's context window. Channel sessions are resident and every wake carries
 * their whole history; an idle channel conversation cannot be compacted by the plugin, so
 * the automatic compaction before a step must not wait until the window is
 * 80 % full (the DSH default).
 */
export const CHANNEL_COMPACTION_THRESHOLD_RATIO = 0.25

/** @typedef {import('./core/types.js').TdModelRef} TdModelRef */

/**
 * @param {TdModelRef|null} summaryModel
 * @param {{thresholdRatio?:number}} [opts]
 */
function compactionGroup(summaryModel, { thresholdRatio } = {}) {
  return {
    id: 'compaction',
    name: 'cordis:group',
    group: true,
    isolate: { compaction: true },
    config: [
      {
        id: 'compaction-basic',
        name: '@deepseek-ai/dsh-compaction-basic',
        // summarizationProvider / summarizationModel must come as a pair.
        config: {
          ...(summaryModel ? { summarizationProvider: summaryModel.provider, summarizationModel: summaryModel.model } : {}),
          ...(thresholdRatio ? { thresholdRatio } : {}),
        },
      },
    ],
  }
}

/**
 * @param {TdModelRef|null} summaryModel the configured channel model
 * @param {{win?:boolean}} [opts]
 */
export function buildPresetDefinitions(summaryModel, { win = IS_WIN } = {}) {
  const shellRows = [
    { id: 'tool-bash', name: '@deepseek-ai/dsh-tool-bash', disabled: win },
    { id: 'tool-pwsh', name: '@deepseek-ai/dsh-tool-pwsh', disabled: !win },
  ]
  const main = {
    id: MAIN_PRESET_ID,
    name: 'Task discovery · main agent (plugin internal)',
    description: 'Used by the dsh-task-discovery plugin for its own main conversation: shell, file read/write, file search, web search and fetch, scheduled reminders, compaction. Not meant for ordinary chats.',
    order: 900,
    plugins: [
      { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: 'You are an assistant running inside DeepSeek Harness.' } },
      { id: 'time-context', name: '@deepseek-ai/dsh-time-context' },
      ...shellRows,
      { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs' },
      { id: 'tool-fs-search', name: '@deepseek-ai/dsh-tool-fs-search', config: { sampleOverCapGlobResults: false } },
      { id: 'tool-web', name: '@deepseek-ai/dsh-tool-web', config: { search: true, fetch: true } },
      // schedule_create / schedule_list / schedule_view / schedule_edit: one-time deadline reminders to this conversation.
      { id: 'tool-schedule', name: '@deepseek-ai/dsh-tool-schedule' },
      compactionGroup(summaryModel),
    ],
  }
  const channel = {
    id: CHANNEL_PRESET_ID,
    name: 'Task discovery · channel agent (plugin internal)',
    description: 'Used by the dsh-task-discovery plugin for its channel conversations: read-only files, file search, web search and fetch, shell (only for channels allowed to use it), compaction. Not meant for ordinary chats.',
    order: 901,
    plugins: [
      { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: 'You are an assistant running inside DeepSeek Harness.' } },
      { id: 'time-context', name: '@deepseek-ai/dsh-time-context' },
      ...shellRows,
      { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs', config: { read: true, readImage: false, write: false, edit: false } },
      { id: 'tool-fs-search', name: '@deepseek-ai/dsh-tool-fs-search', config: { sampleOverCapGlobResults: false } },
      { id: 'tool-web', name: '@deepseek-ai/dsh-tool-web', config: { search: true, fetch: true } },
      compactionGroup(summaryModel, { thresholdRatio: CHANNEL_COMPACTION_THRESHOLD_RATIO }),
    ],
  }
  return { main, channel }
}

// DSH exposes only the summary route, so effort-only switches need no preset reload.
/** @param {TdModelRef|null|undefined} m */
const modelKey = (m) => (m ? `${m.provider}\u0000${m.model}` : '')

/**
 * @param {{getPresets:()=>any, logger:{warn?:Function, info?:Function}, auditDelayMs?:number}} deps
 */
export function createPresetManager({ getPresets, logger, auditDelayMs = AUDIT_DELAY_MS }) {
  /** @type {(()=>Promise<void>)[]} */
  let unregisters = []
  /** @type {string|null} */
  let registeredKey = null
  /** @type {string|null} */
  let error = null
  let stopped = false
  /** @type {Promise<void>} */
  let chain = Promise.resolve()
  /** @type {any} */
  let auditTimer = null

  async function unregisterAll() {
    const list = unregisters
    unregisters = []
    registeredKey = null
    for (const u of list.reverse()) {
      try {
        await u()
      } catch (err) {
        logger.warn?.(`[task-discovery] preset unregister failed: ${/** @type {Error} */ (err)?.message ?? err}`)
      }
    }
  }

  /** @param {TdModelRef|null} summaryModel */
  async function doSync(summaryModel) {
    if (stopped) return
    const key = modelKey(summaryModel)
    if (registeredKey === key && unregisters.length === 2) return
    const presets = getPresets()
    await unregisterAll()
    const defs = buildPresetDefinitions(summaryModel)
    try {
      for (const def of [defs.main, defs.channel]) unregisters.push(await presets.register(def))
      registeredKey = key
      error = null
      clearTimeout(auditTimer)
      auditTimer = setTimeout(() => void audit(), auditDelayMs)
      auditTimer.unref?.()
    } catch (err) {
      error = `Preset registration failed: ${/** @type {Error} */ (err)?.message ?? err}`
      logger.warn?.(`[task-discovery] ${error}`)
      await unregisterAll()
    }
  }

  /** A registered preset the registry marks broken becomes the error. Never throws. */
  async function audit() {
    if (stopped || !unregisters.length) return
    try {
      const bad = (await getPresets().list()).filter((/** @type {any} */ p) => (p.id === MAIN_PRESET_ID || p.id === CHANNEL_PRESET_ID) && p.broken)
      if (bad.length) error = bad.map((/** @type {any} */ p) => `${p.id}: ${p.broken}`).join('; ')
    } catch (err) {
      logger.warn?.(`[task-discovery] preset audit failed: ${/** @type {Error} */ (err)?.message ?? err}`)
    }
  }

  return {
    /** Register (or re-register for a new summary model). Serialized; never throws. @param {TdModelRef|null} summaryModel */
    sync(summaryModel) {
      chain = chain.then(() => doSync(summaryModel)).catch((err) => {
        error = String(err?.message ?? err)
      })
      return chain
    },
    /** Check the registry list for a broken preset now (tests; also runs by itself after each registration). */
    audit,
    /** Last error, or null when both presets are registered. */
    error: () => error,
    registered: () => unregisters.length === 2,
    async stop() {
      stopped = true
      clearTimeout(auditTimer)
      await chain.catch(() => {})
      await unregisterAll()
    },
  }
}
