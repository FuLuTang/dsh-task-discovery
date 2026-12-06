// Pure parts of the agent runtime: prompts, turn accounting, tool filtering,
// turn-source classification, presets, model catalog.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  resolveOutputLanguage, renderMainWakeMessage, renderChannelWakeMessage, renderChannelInstructions, renderNotesContext,
  MAIN_ROLE_SECTION, READ_ONLY_PROBING, CHANNEL_ROLE_SECTION, renderChannelAskMessage, renderRelayMessage, relaySummary, DISCOVERY_REACH, kickoffRequest, discoveryRequest, clip, PENDING_ITEMS_MAX, renderMainContext,
} from '../host/prompts.js'
import {
  usageDelta, newTurnMeter, meterAssistantMessage, meterTick, wakeResult, busyResult, channelToolFilter, turnSourceOf,
  isUserTypedMessage, lastUserMessageTime, textOfContent, SHELL_TOOL_NAMES,
} from '../host/turns.js'
import { buildPresetDefinitions, createPresetManager, MAIN_PRESET_ID, CHANNEL_PRESET_ID, CHANNEL_COMPACTION_THRESHOLD_RATIO } from '../host/presets.js'
import { flattenCatalog, createModelCatalog, failedProviders } from '../host/models.js'
import { buildMainWakeContext } from '../host/core/wake.js'
import { defaultState } from '../host/store.js'

const NOW = Date.UTC(2026, 11, 4, 12)
const CFG = { budgetDaily: 10, guardCalls: 3, guardMin: 40 }

test('output language: explicit setting wins, auto follows host zh*, else English', () => {
  assert.equal(resolveOutputLanguage('en', 'zh'), 'en')
  assert.equal(resolveOutputLanguage('zh', null), 'zh')
  assert.equal(resolveOutputLanguage('auto', 'zh-CN'), 'zh')
  assert.equal(resolveOutputLanguage('auto', 'fr'), 'fr', 'auto follows any of the eight UI languages')
  assert.equal(resolveOutputLanguage('auto', 'pt-BR'), 'pt')
  assert.equal(resolveOutputLanguage('auto', 'ja_JP'), 'ja')
  assert.equal(resolveOutputLanguage('auto', 'it-IT'), 'en', 'other languages fall back to English')
  assert.equal(resolveOutputLanguage('de', 'zh'), 'de')
  assert.equal(resolveOutputLanguage('bogus', 'ru'), 'ru')
  assert.equal(resolveOutputLanguage('auto', null), 'en')
})

test('plugin wake message: feedback only (state lives in the standing context); discovery goal; language', () => {
  const wakeContext = buildMainWakeContext({
    state: defaultState(), eventsById: new Map(), channels: [], dshWorkspaces: [], config: { budgetDaily: 300 }, now: NOW, tz: 0,
    trigger: 'feedback', feedback: [{ kind: 'clicked', eventId: 'ev_1', title: 'T', scope: 'global', workspaceId: null, at: NOW }],
  })
  const text = renderMainWakeMessage({ source: 'feedback', wakeContext, firstDiscovery: false, tz: 0 })
  assert.match(text, /User feedback \(1\)/)
  assert.doesNotMatch(text, /model calls remain/, 'the budget is a standing context block')
  assert.doesNotMatch(text, /Global list/, 'lists are in the standing context')
  assert.doesNotMatch(text, /Discovery request/)
  const disc = renderMainWakeMessage({ source: 'discovery', wakeContext, firstDiscovery: true, tz: 0 })
  assert.match(disc, /first run/)
  assert.notEqual(discoveryRequest(true), discoveryRequest(false))
  assert.doesNotMatch(discoveryRequest(false), /Change nothing/)
  const ctx = renderMainContext({ notes: 'n', language: 'zh', maxItems: 3, listCap: 6 })
  assert.match(ctx, /Simplified Chinese/)
  assert.match(ctx, /at most 3 events; each list holds at most 6/)
})

test('channel wake message lists pending items, clips long text and lists anchors', () => {
  const pending = Array.from({ length: PENDING_ITEMS_MAX + 2 }, (_, i) => ({ scriptId: 's1', at: NOW, externalId: `x${i}`, url: null, time: null, text: i === 0 ? 'a'.repeat(5000) : `item ${i}` }))
  const text = renderChannelWakeMessage({ reason: 'pending', pending, anchors: [{ externalId: 'x9', url: 'https://e.x/9', title: 'T9' }], remainingBudget: 7, now: NOW, tz: 0 })
  assert.equal(text.match(/<item /g).length, PENDING_ITEMS_MAX, 'one wake shows at most PENDING_ITEMS_MAX items')
  assert.match(text, /more chars/)
  assert.match(text, /x9 https:\/\/e\.x\/9 "T9"/)
  assert.match(renderChannelWakeMessage({ reason: 'quiet', pending: [], anchors: [], remainingBudget: 1, now: NOW, tz: 0 }), /found nothing new/)
  assert.match(renderChannelWakeMessage({ reason: 'no-script', pending: [], anchors: [], remainingBudget: 1, now: NOW, tz: 0 }), /no scripts/)
  assert.match(renderChannelAskMessage({ question: 'Q?', remainingBudget: 3 }), /Q\?$/)
  assert.equal(clip('abc', 5), 'abc')
})

test('channel instructions and notes context', () => {
  assert.match(renderChannelInstructions({ name: 'Mail', instructions: 'watch inbox', builtin: null }), /watch inbox/)
  assert.match(renderChannelInstructions({ name: 'Conv', instructions: '', builtin: 'conversation' }), /built-in conversation channel/)
  assert.match(renderNotesContext(''), /empty/)
  assert.match(renderNotesContext('likes PRs'), /likes PRs/)
})

test('usage delta and turn meter: guard by calls, wrap-up notice once', () => {
  assert.deepEqual(usageDelta({ inputTokens: 10, outputTokens: 5, cacheReadTokens: 100 }), { calls: 1, inputTokens: 10, outputTokens: 5, cacheReadTokens: 100 })
  assert.deepEqual(usageDelta(undefined), { calls: 1, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 })
  let m = newTurnMeter(NOW)
  let r = meterAssistantMessage(m, { usage: { inputTokens: 1, outputTokens: 1 }, now: NOW, dailyCallsBefore: 8, config: CFG })
  assert.equal(r.cancel, false)
  assert.equal(r.wrapUp, false)
  r = meterAssistantMessage(r.meter, { usage: {}, now: NOW, dailyCallsBefore: 9, config: CFG })
  assert.equal(r.wrapUp, true, 'crossing the daily cap asks to wrap up')
  assert.equal(r.cancel, false, 'the daily cap never cancels')
  r = meterAssistantMessage(r.meter, { usage: {}, now: NOW, dailyCallsBefore: 9, config: CFG })
  assert.equal(r.wrapUp, false, 'only once')
  assert.equal(r.cancel, true, 'guardCalls=3 reached')
  assert.equal(r.meter.guardTripped, 'calls')
  m = r.meter
  r = meterAssistantMessage(m, { usage: {}, now: NOW, dailyCallsBefore: 0, config: CFG })
  assert.equal(r.cancel, false, 'cancel is requested once')
})

test('turn meter: time guard', () => {
  const m = newTurnMeter(NOW)
  assert.equal(meterTick(m, NOW + 39 * 60_000, CFG).cancel, false)
  const t = meterTick(m, NOW + 40 * 60_000, CFG)
  assert.equal(t.cancel, true)
  assert.equal(t.meter.guardTripped, 'time')
  assert.equal(meterTick(t.meter, NOW + 50 * 60_000, CFG).cancel, false)
})

test('wake results', () => {
  const m = { ...newTurnMeter(NOW), calls: 2, inputTokens: 3, outputTokens: 4, cacheReadTokens: 5 }
  assert.deepEqual(wakeResult({ meter: m, reason: { kind: 'completed' }, now: NOW + 10 }), { ok: true, calls: 2, inputTokens: 3, outputTokens: 4, cacheReadTokens: 5, durationMs: 10, stopped: null })
  assert.equal(wakeResult({ meter: { ...m, guardTripped: 'calls' }, reason: { kind: 'aborted' }, now: NOW }).stopped, 'guard')
  assert.equal(wakeResult({ meter: m, reason: { kind: 'aborted' }, now: NOW }).stopped, 'aborted')
  assert.equal(wakeResult({ meter: m, reason: { kind: 'error', error: { message: 'boom' } }, now: NOW }).error, 'boom')
  assert.equal(wakeResult({ meter: m, reason: { kind: 'blocked' }, now: NOW }).stopped, 'error')
  assert.equal(wakeResult({ meter: m, reason: null, now: NOW, error: 'x' }).stopped, 'error')
  assert.equal(wakeResult({ meter: m, reason: null, now: NOW, error: 'x', aborted: true }).stopped, 'aborted')
  assert.equal(busyResult(NOW).stopped, 'busy')
})

test('channel tool filter: whitelist, unknown names, shell', () => {
  const available = ['read', 'grep', 'bash', 'web_fetch', 'td_report', 'email_list']
  const own = ['td_report']
  assert.deepEqual(channelToolFilter({ whitelist: null, shell: true, available, ownTools: own }), { dropped: [] })
  assert.deepEqual(channelToolFilter({ whitelist: null, shell: false, available, ownTools: own }), { dropped: [], deny: [...SHELL_TOOL_NAMES] })
  const f = channelToolFilter({ whitelist: ['read', 'nope', 'td_report', 'bash'], shell: false, available, ownTools: own })
  assert.deepEqual(f.allow, ['read'])
  assert.deepEqual(f.dropped, ['nope'])
  assert.deepEqual(f.deny, [...SHELL_TOOL_NAMES])
  const g = channelToolFilter({ whitelist: ['read'], shell: true, available, ownTools: own })
  assert.deepEqual(g.allow, ['read', 'bash'])
  assert.equal(g.deny, undefined)
  assert.deepEqual(channelToolFilter({ whitelist: [], shell: false, available, ownTools: own }).allow, [])
})

test('plugin turn vs user turn', () => {
  assert.equal(turnSourceOf({ pluginTurnActive: false, wakeSource: 'report' }), 'user')
  assert.equal(turnSourceOf({ pluginTurnActive: true, wakeSource: 'report' }), 'report')
  assert.equal(turnSourceOf({ pluginTurnActive: true, wakeSource: 'feedback' }), 'feedback')
  assert.equal(turnSourceOf({ pluginTurnActive: true, wakeSource: 'discovery' }), 'discovery')
  const userMsg = { type: 'user/message', time: 5, data: { source: { kind: 'user' } } }
  const pluginMsg = { type: 'user/message', time: 9, data: { source: { kind: 'task-discovery' } } }
  assert.equal(isUserTypedMessage(userMsg), true)
  assert.equal(isUserTypedMessage(pluginMsg), false)
  assert.equal(lastUserMessageTime([userMsg, pluginMsg, { type: 'turn/end' }]), 5)
  assert.equal(lastUserMessageTime([pluginMsg]), null)
  assert.equal(textOfContent([{ type: 'text', text: 'a' }, { type: 'reasoning', text: 'x' }, { type: 'text', text: 'b' }]), 'ab')
})

test('preset definitions: summary model pair, read-only channel fs, platform shell', () => {
  const { main, channel } = buildPresetDefinitions({ provider: 'p', model: 'm' }, { win: false })
  assert.equal(main.id, MAIN_PRESET_ID)
  assert.equal(channel.id, CHANNEL_PRESET_ID)
  const cb = (/** @type {any} */ d) => d.plugins.find((p) => p.id === 'compaction').config[0].config
  assert.deepEqual(cb(main), { summarizationProvider: 'p', summarizationModel: 'm' })
  assert.deepEqual(cb(buildPresetDefinitions(null).channel), { thresholdRatio: CHANNEL_COMPACTION_THRESHOLD_RATIO }, 'channel conversations compact early (resident, full history on every wake)')
  assert.equal(cb(main).thresholdRatio, undefined, 'the main conversation keeps the DSH default')
  assert.ok(!main.plugins.some((p) => p.id === 'tool-subagent-control'), 'channels are ordinary conversations: no subagent control tools')
  assert.ok(main.plugins.some((p) => p.id === 'tool-schedule' && p.name === '@deepseek-ai/dsh-tool-schedule'), 'the main agent can set deadline reminders')
  assert.ok(!channel.plugins.some((p) => p.name === '@deepseek-ai/dsh-tool-schedule'), 'channels cannot schedule')
  assert.equal(channel.plugins.find((p) => p.id === 'tool-fs').config.write, false)
  assert.equal(main.plugins.find((p) => p.id === 'tool-bash').disabled, false)
  assert.equal(main.plugins.find((p) => p.id === 'tool-pwsh').disabled, true)
  assert.match(main.name, /plugin internal/)
})

test('preset manager: unregisters before re-registering, reports failures', async () => {
  const live = new Set()
  const presets = {
    async register(/** @type {any} */ def) {
      if (live.has(def.id)) throw new Error(`Duplicate agent preset: ${def.id}`)
      live.add(def.id)
      return async () => { live.delete(def.id) }
    },
  }
  const mgr = createPresetManager({ getPresets: () => presets, logger: {} })
  await mgr.sync({ provider: 'p', model: 'm' })
  await mgr.sync({ provider: 'p', model: 'm2' })
  await mgr.sync({ provider: 'p', model: 'm2' })
  assert.equal(mgr.error(), null)
  assert.equal(live.size, 2)
  await mgr.stop()
  assert.equal(live.size, 0)
  const none = createPresetManager({ getPresets: () => undefined, logger: {} })
  await none.sync(null)
  assert.match(String(none.error()), /not available/)
})

test('model catalog: flatten, failed providers, availability', async () => {
  const catalog = { groups: [{ id: 'deepseek-official', name: 'DeepSeek', models: [{ id: 'deepseek-flash', name: 'Flash' }] }], failures: [{ id: 'broken', name: 'B', message: 'x' }] }
  assert.deepEqual(flattenCatalog(catalog), [{ provider: 'deepseek-official', model: 'deepseek-flash', label: 'DeepSeek / Flash' }])
  assert.deepEqual([...failedProviders(catalog)], ['broken'])
  const mc = createModelCatalog({ getSessionController: () => ({ modelCatalog: async () => catalog }), logger: {}, now: () => NOW })
  assert.equal(mc.isAvailable({ provider: 'x', model: 'y' }), true, 'unknown before the first load')
  await mc.list()
  assert.equal(mc.isAvailable({ provider: 'deepseek-official', model: 'deepseek-flash' }), true)
  assert.equal(mc.isAvailable({ provider: 'deepseek-official', model: 'nope' }), false)
  assert.equal(mc.isAvailable({ provider: 'broken', model: 'any' }), true)
})

test('due decisions survive a clock moved backwards', async () => {
  const { isScriptRoundDue, channelWakeReason, discoveryDecision, deliveryDecision } = await import('../host/core/due.js')
  assert.equal(isScriptRoundDue({ lastScriptRoundAt: NOW + 3600_000, scriptIntervalMin: 60, now: NOW }), true)
  const ch = { enabled: true, deleted: false, builtin: null, pending: [], scripts: [], lastWakeAt: NOW + 3600_000, createdAt: NOW, minWakeIntervalMin: 0 }
  assert.equal(channelWakeReason(ch, { quietWakeHours: 6, conversationWakeHours: 6, now: NOW }), 'no-script')
  assert.equal(discoveryDecision({ operational: true, firstDiscoveryDone: true, lastDiscoveryAt: NOW + 1, discoveryIntervalDays: 3, now: NOW }).due, true)
  assert.equal(deliveryDecision({ reportCount: 1, feedbackCount: 0, mainLastWakeAt: null, feedbackWakeHours: 6, mainBusy: false, mainLastUserMessageAt: NOW + 60_000, userActiveWindowMin: 15, now: NOW }).deliver, true)
})

test('configuration request: full initialisation vs existing channels (switch state, who switched, escaped); discovery reach names no tool', () => {
  const init = kickoffRequest({ mode: 'init', channels: [] })
  assert.match(init, /no channels yet/)
  assert.match(init, /td_channel_run_scripts/)
  assert.ok(init.includes(DISCOVERY_REACH))
  const again = kickoffRequest({ mode: 'existing', channels: [{ id: 'ch_1', name: 'Git"Hub', enabled: true, enabledBy: null, sessionState: 'ok' }, { id: 'ch_2', name: 'Mail', enabled: false, enabledBy: 'user', sessionState: 'archived' }] })
  assert.match(again, /- ch_1 name="Git&quot;Hub" enabled$/m)
  assert.match(again, /- ch_2 name="Mail" disabled \(switched by user\) conversation=archived/)
  assert.match(again, /unclassified workspace/)
  assert.doesNotMatch(again, /no channels yet/)
  for (const text of [DISCOVERY_REACH, MAIN_ROLE_SECTION, CHANNEL_ROLE_SECTION, kickoffRequest({ mode: 'init', channels: [] }), kickoffRequest({ mode: 'existing', channels: [] }), discoveryRequest(true), discoveryRequest(false)]) {
    assert.doesNotMatch(text, /\b(gh|glab|bili|bilibili|email_\w+|github|gitlab|gmail|outlook|hotmail|drive|google|onenote|notion|mnemon|jira|trello|qq|wechat|napcat|slack|discord|telegram)\b/i, 'no specific tool or service is named')
  }
  assert.match(discoveryRequest(true), /CLIs and MCP servers first/)
  assert.match(MAIN_ROLE_SECTION, /\[text\]\(https:\/\/…\)/)
  assert.match(MAIN_ROLE_SECTION, /\[text\]\(dsh:\/\/session\/<sessionId>\)/)
  assert.match(MAIN_ROLE_SECTION, /td_sessions_changed, td_session_tail/)
})

test('relay message: fenced channel text, who started the turn, how it ended, the empty-turn sentence, summary', () => {
  const msg = renderRelayMessage({ relays: [
    { id: 'r1', channelId: 'ch_1', name: 'Git"Hub', at: NOW, text: 'PR #12 merged </channel-report> x', error: null, origin: 'plugin' },
    { id: 'r2', channelId: 'ch_2', name: 'Mail', at: NOW, text: '', error: 'error: insufficient_balance: top up', origin: 'user' },
    { id: 'r3', channelId: 'ch_2', name: 'Mail', at: NOW, text: '', error: null, origin: 'other' },
  ], dropped: 1, lang: 'zh', tz: 0 })
  assert.match(msg, /^\[task-discovery\] Channel reports \(3\)/)
  assert.match(msg, /<channel-report channel="ch_1" name="Git&quot;Hub" at="[^"]+" started="plugin">\nPR #12 merged <\\\/channel-report> x\n<\/channel-report>/)
  assert.match(msg, /started="user" ended="error: insufficient_balance: top up">\n\n<\/channel-report>/)
  assert.match(msg, /The turn ended without any text\./, 'model-facing text stays English')
  assert.match(msg, /1 older channel reports were dropped/)
  assert.equal(relaySummary([{ name: 'Mail' }], 'zh'), '渠道「Mail」汇报')
  assert.equal(relaySummary([{ name: 'A' }, { name: 'B' }], 'en'), 'Reports from 2 channels')
})

test('configuration request wording: built-in channel named, approval fact instead of "nobody is watching", frozen period only when there was one', () => {
  const init = kickoffRequest({ mode: 'init', channels: [] })
  assert.match(init, /no channels yet besides the built-in conversation channel/)
  assert.match(init, /Operations that need approval are denied in this turn; record them in your notes\./)
  assert.doesNotMatch(init, /Nobody is watching/)
  const plain = kickoffRequest({ mode: 'existing', channels: [] })
  assert.doesNotMatch(plain, /While there was no main conversation/)
  assert.match(kickoffRequest({ mode: 'existing', channels: [], afterFreeze: true }), /^While there was no main conversation, scripts did not run and no channel was woken\./)
  assert.match(kickoffRequest({ mode: 'existing', channels: [], relays: [{}] }), /no channel was woken; queued channel reports follow\./)
  assert.match(DISCOVERY_REACH, /using as many of the tools available here/)
  assert.match(DISCOVERY_REACH, /td_tools_list/)
  assert.doesNotMatch(MAIN_ROLE_SECTION, /Nobody is watching/)
  assert.match(MAIN_ROLE_SECTION, /an archived or missing one is recreated the next time the channel runs/)
  assert.doesNotMatch(MAIN_ROLE_SECTION, /only when the user asks/, 'the deletion rule lives in td_channel_delete')
  assert.match(CHANNEL_ROLE_SECTION, /including turns the user starts here/)
  assert.match(discoveryRequest(true), /standing context/)
  const wake = renderMainWakeMessage({ source: 'discovery', wakeContext: null, firstDiscovery: false, kickoff: { mode: 'init', channels: [] }, tz: 0 })
  assert.match(wake, /^\[task-discovery\] Plugin wake \(configuration\)\./)
})

test('discovery and channel role ask for read-only probing of user accounts', async () => {
  const m = await import('../host/prompts.js')
  assert.ok(m.DISCOVERY_REACH.includes(m.READ_ONLY_PROBING))
  assert.ok(m.CHANNEL_ROLE_SECTION.includes(m.READ_ONLY_PROBING))
  assert.match(m.READ_ONLY_PROBING, /read\/unread/)
})

test('revision 5 prompts: channels are sources of information, the main agent connects them, keeps sourced notes, may set reminders', () => {
  assert.match(MAIN_ROLE_SECTION, /Channel: one source of information about the user's work and life — mail, notifications, code repositories, documents, notes, memories, task boards, chat histories/)
  assert.match(MAIN_ROLE_SECTION, /a new project is not a new channel/)
  assert.match(MAIN_ROLE_SECTION, /projects, plans, who does what, deadlines, and where each of these facts comes from/)
  assert.match(MAIN_ROLE_SECTION, /join facts from several sources, point at a gap/)
  assert.match(MAIN_ROLE_SECTION, /names where its facts come from with inline links/)
  assert.match(MAIN_ROLE_SECTION, /td_channel_ask has a channel read, look up or verify something/)
  assert.match(MAIN_ROLE_SECTION, /each with its source and the date it was last verified/)
  assert.match(MAIN_ROLE_SECTION, /schedule_create with target this_session/)
  assert.match(MAIN_ROLE_SECTION, /archived main conversation never fires/)
  assert.match(MAIN_ROLE_SECTION, /Do not create scheduled tasks for any other conversation/)
  assert.match(CHANNEL_ROLE_SECTION, /understand this source/)
  assert.match(CHANNEL_ROLE_SECTION, /give the main agent what it needs to know about it/)
  assert.match(CHANNEL_ROLE_SECTION, /quote or cite what they rest on \(links, file paths, ids\)/)
  assert.match(CHANNEL_ROLE_SECTION, /your own notes about this source can live there/)
  assert.ok(CHANNEL_ROLE_SECTION.includes(READ_ONLY_PROBING))
  assert.match(DISCOVERY_REACH, /documents, notes, memories, chat histories/)
  assert.match(DISCOVERY_REACH, /a script may only check modification times/)
  for (const t of [discoveryRequest(true), discoveryRequest(false), kickoffRequest({ mode: 'init', channels: [] }), kickoffRequest({ mode: 'existing', channels: [] })]) {
    assert.match(t, /sources of information about the user's work and life/)
    assert.doesNotMatch(t, /sources of news/)
  }
})

test('material sources are sources; credential files are not read', () => {
  assert.match(DISCOVERY_REACH, /memories, knowledge bases, notes, documents — are sources too/)
  assert.match(DISCOVERY_REACH, /"it is material, not a to-do list" is not a reason to leave one out/)
  assert.match(READ_ONLY_PROBING, /files holding credentials, tokens or keys are not read\./)
  assert.ok(CHANNEL_ROLE_SECTION.includes(READ_ONLY_PROBING))
  assert.match(MAIN_ROLE_SECTION, /Files holding credentials, tokens or keys are not read, by you or by channel scripts\./)
})


test('equipping and trying a channel: tools for its content, text-only file reading, retry after any change', () => {
  assert.match(MAIN_ROLE_SECTION, /picture what handling its content takes — reading PDF or Office documents, images, archives or web pages, converting formats, parsing JSON or HTML/)
  assert.match(MAIN_ROLE_SECTION, /The file-reading tool reads text only\./)
  assert.match(MAIN_ROLE_SECTION, /after writing or changing a channel's scripts, instructions or tools, run its scripts once/)
})

test('channel reports carry the content itself, not only conclusions or dates; length follows the content', () => {
  assert.match(CHANNEL_ROLE_SECTION, /The main agent cannot see this source; your reports are everything it knows of it/)
  assert.match(CHANNEL_ROLE_SECTION, /a report carries the content itself, not only your conclusions: who said what, the exact requests and conditions, numbers, decisions, open questions, the key passages/)
  assert.match(CHANNEL_ROLE_SECTION, /Dates and deadlines are one kind of such content among others/)
  assert.match(CHANNEL_ROLE_SECTION, /people and how they relate to the user, what others are waiting for the user to do, changes to plans or requirements, contradictions and gaps, and progress all count/)
  assert.match(CHANNEL_ROLE_SECTION, /Answers to the main agent's questions do the same: they quote or cite what they rest on/)
  assert.match(CHANNEL_ROLE_SECTION, /Its length follows the content: much new content makes a long report; when nothing is new, one sentence/)
  assert.match(CHANNEL_ROLE_SECTION, /cut after about 16,000 characters and an answer after about 24,000/)
  assert.match(MAIN_ROLE_SECTION, /You never see a source yourself: channel reports and answers are what you know of it, and they carry the content/)
})

test('feedback facts: skipped = moved away this time; not-interested = does not want suggestions like it', () => {
  assert.match(MAIN_ROLE_SECTION, /skipped means the user moved the item away this time, not-interested means the user said they do not want suggestions like it/)
  assert.doesNotMatch(MAIN_ROLE_SECTION, /dismissed it with x/)
  assert.match(MAIN_ROLE_SECTION, /One such signal does not yet show which aspect is unwanted \(the topic, the source, the kind of task, the timing…\); that may take more signals, so one does not rule out a whole direction\./)
})

test('read-only probing is a recommendation: weigh, try on an unimportant item; scripts are node, Python or one command', () => {
  assert.match(READ_ONLY_PROBING, /^Prefer ways of reading that leave outside state alone/)
  assert.match(READ_ONLY_PROBING, /weigh it: read it if it is worth it, otherwise check the unread count first/)
  assert.match(READ_ONLY_PROBING, /try it on an unimportant item \(an old message, a minor notification\) and see whether its unread state changed/)
  assert.match(READ_ONLY_PROBING, /Channel scripts are node or Python programs, or a single allowed command; commands and requests pass the plugin's command allowlist, and a refusal says why/)
  assert.doesNotMatch(READ_ONLY_PROBING, /when unsure, do not run it|watch only the unread counts/)
  assert.match(MAIN_ROLE_SECTION, /once you have checked that every command it matches leaves outside state unchanged/)
  assert.doesNotMatch(MAIN_ROLE_SECTION, /looking like a read is not enough|When unsure, add nothing/)
})

test('language names for the eight output languages', async () => {
  const { languageName, OUTPUT_LANGUAGES } = await import('../host/prompts.js')
  assert.deepEqual([...OUTPUT_LANGUAGES], ['zh', 'en', 'de', 'es', 'fr', 'ja', 'pt', 'ru'])
  assert.deepEqual(OUTPUT_LANGUAGES.map(languageName), ['Simplified Chinese', 'English', 'German', 'Spanish', 'French', 'Japanese', 'Portuguese', 'Russian'])
  assert.equal(languageName('it'), 'English')
})

test('the main context asks for user-facing text in the resolved language', async () => {
  const { renderMainContext } = await import('../host/prompts.js')
  assert.match(renderMainContext({ notes: '', language: 'fr', maxItems: 3, listCap: 6 }), /in French\./)
  assert.match(renderMainContext({ notes: '', language: 'ja', maxItems: 3, listCap: 6 }), /in Japanese\./)
})

test('scripts notice changes to an item, not only that it exists', () => {
  assert.match(MAIN_ROLE_SECTION, /- Noticing changes: a channel's scripts should notice when an item changes, not only that it exists — at least a changed modification time, size, version or revision id, better what was added\. They need not keep full copies: the channel conversation reads the content once a change is reported\./)
})

test('event links prefer where the fact lives; the prompt says where its facts came from on this machine', () => {
  assert.match(MAIN_ROLE_SECTION, /not to a channel conversation in the plugin's own workspace \(those conversations are where channel agents process reports\)/)
  assert.match(MAIN_ROLE_SECTION, /the source itself, the plugin's page, the matching conversation in another workspace, or a web address the user would normally open — composed from what is known even when the content reached this machine another way/)
  assert.match(MAIN_ROLE_SECTION, /The prompt says where on this machine its facts came from: how they were obtained and where to find them again\./)
})

test('re-check what a channel reported before suggesting; confirmed ranks a little higher, unconfirmed is still suggested', () => {
  assert.match(MAIN_ROLE_SECTION, /- Checking before suggesting: a channel's report is its reading of the source and may misread what the text means\. Before suggesting something it found, re-check the original item yourself or confirm it another way where you can; a confirmed suggestion can rank a little higher\. One you cannot confirm is still suggested on your own judgement, not dropped\./)
})
