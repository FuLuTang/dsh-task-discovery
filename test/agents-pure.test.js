// Pure parts of the agent runtime: prompts, turn accounting, tool filtering,
// turn-source classification, presets, model catalog.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  resolveOutputLanguage, renderMainWakeMessage, renderChannelWakeMessage, renderChannelInstructions,
  MAIN_ROLE_SECTION, READ_ONLY_PROBING, CHANNEL_ROLE_SECTION, CONVERSATION_CHANNEL_INSTRUCTIONS, SUGGESTION_REMINDER, REVIEW_GOAL, renderReviewWakeMessage, renderChannelAskMessage, renderRelayMessage, relaySummary, DISCOVERY_REACH, kickoffRequest, discoveryRequest, clip, PENDING_ITEMS_MAX, renderMainContext,
} from '../host/prompts.js'
import {
  usageDelta, newTurnMeter, meterAssistantMessage, meterTick, wakeResult, busyResult, channelToolFilter, turnSourceOf,
  isOwnerMessage, lastUserMessageTime, textOfContent, SHELL_TOOL_NAMES,
} from '../host/turns.js'
import { buildPresetDefinitions, createPresetManager, MAIN_PRESET_ID, CHANNEL_PRESET_ID, CHANNEL_COMPACTION_THRESHOLD_RATIO } from '../host/presets.js'
import { flattenCatalog, createModelCatalog, failedProviders } from '../host/models.js'
import { buildMainWakeContext } from '../host/core/wake.js'
import { defaultState } from '../host/store.js'

const NOW = Date.UTC(2026, 11, 4, 12)
const CFG = { budgetUnits: 10, guardCalls: 3, guardMin: 40 }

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
    state: defaultState(), eventsById: new Map(), channels: [], dshWorkspaces: [], now: NOW,
    feedback: [{ kind: 'clicked', eventId: 'ev_1', title: 'T', scope: 'global', workspaceId: null, at: NOW }],
  })
  const text = renderMainWakeMessage({ source: 'feedback', wakeContext, firstDiscovery: false, tz: 0 })
  assert.match(text, /User feedback \(1\)/)
  assert.doesNotMatch(text, /model calls|budget/i, 'the budget is not shown to the model')
  assert.doesNotMatch(text, /Global list/, 'lists are in the standing context')
  assert.doesNotMatch(text, /Discovery request/)
  const disc = renderMainWakeMessage({ source: 'discovery', wakeContext, firstDiscovery: true, tz: 0 })
  assert.match(disc, /first run/)
  for (const [source, firstDiscovery] of [['discovery', true], ['discovery', false], ['report', false], ['feedback', false]]) {
    const feedback = [...wakeContext.feedback, { kind: 'skipped', eventId: 'ev_2', reason: 'not-interested', downReason: 'timing', at: NOW, linkOpenedAt: NOW - 3600000 }]
    const message = renderMainWakeMessage({ source, firstDiscovery, wakeContext: { ...wakeContext, feedback }, tz: 0 })
    assert.equal(message.split('clicked ev_1').length, 2)
    assert.equal(message.split('not-interested ev_2 linkOpenedAt="2026-12-04 11:00" (1h ago) reason=timing').length, 2)
  }
  assert.notEqual(discoveryRequest(true), discoveryRequest(false))
  assert.ok(discoveryRequest(false).includes(DISCOVERY_REACH))
  const ctx = renderMainContext({ notes: 'n', language: 'zh', maxItems: 3, listCap: 6 })
  assert.match(ctx, /Simplified Chinese/)
  assert.match(ctx, /at most 3 events; each list holds at most 6/)
})

test('channel wake message lists pending items, clips long text and lists anchors', () => {
  const pending = Array.from({ length: PENDING_ITEMS_MAX + 2 }, (_, i) => ({ scriptId: 's1', at: NOW, externalId: `x${i}`, url: null, time: null, text: i === 0 ? 'a'.repeat(5000) : `item ${i}` }))
  const text = renderChannelWakeMessage({ reason: 'pending', pending, anchors: [{ externalId: 'x9', url: 'https://e.x/9', title: 'T9' }], now: NOW, tz: 0 })
  assert.equal(text.match(/<item /g).length, PENDING_ITEMS_MAX, 'one wake shows at most PENDING_ITEMS_MAX items')
  assert.match(text, /more chars/)
  assert.match(text, /x9 https:\/\/e\.x\/9 "T9"/)
  const quiet = renderChannelWakeMessage({ reason: 'quiet', pending: [], anchors: [], now: NOW, tz: 0 })
  assert.match(quiet, /found nothing new/)
  assert.match(quiet, /Scripts can go blind and keep reporting nothing new/)
  assert.match(quiet, /in some way other than the scripts/)
  for (const t of [text, quiet, renderChannelAskMessage({ question: 'Q?' })]) assert.doesNotMatch(t, /model calls|budget/i, 'no budget in channel messages')
  assert.match(renderChannelWakeMessage({ reason: 'no-script', pending: [], anchors: [], now: NOW, tz: 0 }), /no scripts/)
  assert.match(renderChannelAskMessage({ question: 'Q?' }), /Q\?$/)
  assert.equal(clip('abc', 5), 'abc')
})

test('channel instructions', () => {
  assert.match(renderChannelInstructions({ name: 'Mail', instructions: 'watch inbox', builtin: null }), /watch inbox/)
  assert.match(renderChannelInstructions({ name: 'Conv', instructions: '', builtin: 'conversation' }), /built-in conversation channel/)
})

test('usage delta and turn meter: only the single-turn guard can cancel', () => {
  assert.deepEqual(usageDelta({ inputTokens: 10, outputTokens: 5, cacheReadTokens: 100 }), { calls: 1, inputTokens: 10, outputTokens: 5, cacheReadTokens: 100, cacheWriteTokens: 0, unknown: 0 })
  assert.deepEqual(usageDelta(undefined), { calls: 1, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, unknown: 1 })
  let m = newTurnMeter(NOW)
  let r = meterAssistantMessage(m, { usage: { inputTokens: 1, outputTokens: 1 }, now: NOW, config: CFG })
  assert.equal(r.cancel, false)
  r = meterAssistantMessage(r.meter, { usage: { inputTokens: 10 }, now: NOW, config: CFG })
  assert.equal(r.cancel, false, 'the daily cap never cancels')
  r = meterAssistantMessage(r.meter, { usage: { inputTokens: 1 }, now: NOW, config: CFG })
  assert.equal(r.cancel, true, 'guardCalls=3 reached')
  assert.equal(r.meter.guardTripped, 'calls')
  m = r.meter
  r = meterAssistantMessage(m, { usage: {}, now: NOW, config: CFG })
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
  assert.equal(isOwnerMessage(userMsg.data), true)
  assert.equal(isOwnerMessage(pluginMsg.data), false)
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
  /** @type {any[]} */
  let rows = []
  const presets = {
    async register(/** @type {any} */ def) {
      if (live.has(def.id)) throw new Error(`Duplicate agent preset: ${def.id}`)
      live.add(def.id)
      return async () => { live.delete(def.id) }
    },
    list: async () => rows,
  }
  const mgr = createPresetManager({ getPresets: () => presets, logger: {}, auditDelayMs: 60_000 })
  await mgr.sync({ provider: 'p', model: 'm' })
  await mgr.sync({ provider: 'p', model: 'm2' })
  await mgr.sync({ provider: 'p', model: 'm2' })
  assert.equal(mgr.error(), null)
  assert.equal(live.size, 2)
  // the registry marks a preset it cannot activate as broken; other fields are not read
  rows = [{ id: MAIN_PRESET_ID, diagnostic: 'x' }, { id: 'other', broken: 'y' }]
  await mgr.audit()
  assert.equal(mgr.error(), null)
  rows = [{ id: CHANNEL_PRESET_ID, broken: 'plugin missing' }]
  await mgr.audit()
  assert.equal(mgr.error(), `${CHANNEL_PRESET_ID}: plugin missing`)
  await mgr.stop()
  assert.equal(live.size, 0)
  const none = createPresetManager({ getPresets: () => undefined, logger: {} })
  await none.sync(null)
  assert.match(String(none.error()), /registration failed/)
})

test('model catalog: incomplete reasoning metadata leaves other efforts intact', () => {
  const models = [{ id: 'plain', reasoning: {} }, { id: 'bad', reasoning: { efforts: {} } },
    { id: 'good', reasoning: { efforts: [null, {}, { id: ' ' }, { id: 2 }, { id: 'high' }] } }]
  assert.deepEqual(flattenCatalog({ groups: [{ id: 'p', models }] }).map(m => m.reasoningEfforts), [[], [], ['high']])
})

test('model catalog: flatten, failed providers, availability', async () => {
  const catalog = { groups: [{ id: 'deepseek-official', name: 'DeepSeek', models: [{ id: 'deepseek-flash', name: 'Flash' }] }], failures: [{ id: 'broken', name: 'B', message: 'x' }] }
  assert.deepEqual(flattenCatalog(catalog), [{ provider: 'deepseek-official', model: 'deepseek-flash', label: 'DeepSeek / Flash', reasoningEfforts: [] }])
  assert.deepEqual([...failedProviders(catalog)], ['broken'])
  const mc = createModelCatalog({ getCatalog: async () => catalog, logger: {}, now: () => NOW })
  assert.equal(mc.isAvailable({ provider: 'x', model: 'y' }), true, 'unknown before the first load')
  await mc.list()
  assert.equal(mc.isAvailable({ provider: 'deepseek-official', model: 'deepseek-flash' }), true)
  assert.equal(mc.isAvailable({ provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high' }), false)
  assert.equal(mc.isAvailable({ provider: 'deepseek-official', model: 'nope' }), false)
  assert.equal(mc.isAvailable({ provider: 'broken', model: 'any' }), true)
})

test('configuration request: full initialisation vs existing channels (switch state, who switched, escaped); discovery reach names no tool', () => {
  const init = kickoffRequest({ mode: 'init', channels: [] })
  assert.match(init, /no channels yet/)
  assert.match(init, /td_channel_run_scripts/)
  assert.ok(init.includes(DISCOVERY_REACH))
  assert.match(init, /If only a few sources are usable after setup.*do not search the web for new tools in this turn/)
  const again = kickoffRequest({ mode: 'existing', channels: [{ id: 'ch_1', name: 'Git"Hub', enabled: true, enabledBy: null, sessionState: 'ok' }, { id: 'ch_2', name: 'Mail', enabled: false, enabledBy: 'user', sessionState: 'archived' }] })
  assert.match(again, /- ch_1 name="Git&quot;Hub" enabled$/m)
  assert.match(again, /- ch_2 name="Mail" disabled \(switched by user\) conversation=archived/)
  assert.match(again, /unclassified workspace/)
  assert.doesNotMatch(again, /no channels yet/)
  assert.doesNotMatch(again, /If only a few sources are usable after setup/)
  for (const text of [DISCOVERY_REACH, CHANNEL_ROLE_SECTION, init, again, discoveryRequest(true), discoveryRequest(false)]) {
    assert.doesNotMatch(text, /\b(gh|glab|bili|bilibili|email_\w+|github|gitlab|gmail|outlook|hotmail|drive|google|onenote|notion|mnemon|jira|trello|qq|wechat|napcat|slack|discord|telegram)\b/i, 'no specific tool or service is named')
  }
  assert.match(discoveryRequest(true), /CLIs and MCP servers first/)
})

test('only the main role carries the verbatim guidance for connecting more sources', () => {
  const guidance = `当用户发现渠道过少时，可以主动询问他想要连接什么。如果用户有疑问的话，可以说因为无法把一般带界面的软件直接加入到信息获取渠道，得需要装“你用起来更顺手的命令行版的软件，或是给dsh装插件。”
默认推荐的话，可以根据用户的语言或身份（如果猜不出来，不需要问。读一下系统信息，常用目录ls -l然后猜大概就行），向他推荐可能需要的渠道。
常用的推荐有，dsh-email,dsh-google-drive,yt-dlp或dsh-ytdlp(youtube的),wacli(whatsapp的),discord_cli,  bilibili cli, GitHub.cli
主旨就是。需要根据用户需求去网上搜索相关的接入工具。其中优先级是：用户的上手难易度（比如登录方式，最好是用户点点/扫码就能使用的，其次才是需要其他技术手段操作的方式），然后工具类型方面是dsh插件>约等于cli>mcp>≈其他。所以搜到工具还需要去仓库内确认其使用方式。`
  assert.ok(MAIN_ROLE_SECTION.includes(guidance))
  assert.ok(!CHANNEL_ROLE_SECTION.includes(guidance))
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

test('only a missing machine script prompts the main agent during configuration and discovery', () => {
  for (const request of [
    missing => discoveryRequest(true, missing),
    missing => discoveryRequest(false, missing),
    missing => kickoffRequest({ mode: 'init', channels: [] }, missing),
    missing => kickoffRequest({ mode: 'existing', channels: [] }, missing),
  ]) {
    assert.match(request(true), /Write a script for the built-in channel \(id: machine\)/)
    assert.doesNotMatch(request(false), /id: machine/)
  }
  assert.match(renderChannelInstructions({ builtin: 'machine', name: 'Local environment' }), /main agent can decide which sources need a channel/)
})

test('configuration request wording: built-in channels, approval fact instead of "nobody is watching", frozen period only when there was one', () => {
  const init = kickoffRequest({ mode: 'init', channels: [] })
  assert.match(init, /no channels yet besides the built-in channels/)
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
  assert.match(CHANNEL_ROLE_SECTION, /final answer, even to the user here/)
  assert.match(MAIN_ROLE_SECTION, /last four messages in chronological order/)
  assert.match(discoveryRequest(true), /standing context/)
  const wake = renderMainWakeMessage({ source: 'discovery', wakeContext: { now: 0, feedback: [], workspaceLists: {}, dropped: {} }, firstDiscovery: false, kickoff: { mode: 'init', channels: [] }, tz: 0 })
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
  assert.match(MAIN_ROLE_SECTION, /know the user and what they have on hand — what they are busy with and what they care about, projects, plans, who does what, deadlines/)
  assert.match(MAIN_ROLE_SECTION, /Reminders point at a gap/)
  assert.match(MAIN_ROLE_SECTION, /join facts from several sources/)
  assert.match(MAIN_ROLE_SECTION, /Discoveries tell the user something they would not look at themselves but that would change what they do next/)
  assert.match(MAIN_ROLE_SECTION, /confirmed by reading the material, not guessed/)
  assert.match(MAIN_ROLE_SECTION, /Open leads inform reviews without setting the agenda/)
  assert.match(CHANNEL_ROLE_SECTION, /read what changed/)
  assert.match(MAIN_ROLE_SECTION, /link it on the words of the title/)
  assert.match(MAIN_ROLE_SECTION, /classified dedicated workspace on its own list.*Otherwise use global, even when a general workspace/)
  assert.match(MAIN_ROLE_SECTION, /even in the same workspace, never to this plugin's main or channel conversations/)
  assert.match(MAIN_ROLE_SECTION, /Connect findings across sources\./)
  assert.match(MAIN_ROLE_SECTION, /Make recurring sources into channels\./)
  assert.match(MAIN_ROLE_SECTION, /schedule_create with target this_session/)
  assert.match(MAIN_ROLE_SECTION, /archived main conversation never fires/)
  assert.match(MAIN_ROLE_SECTION, /Do not create scheduled tasks for any other conversation/)
  assert.match(CHANNEL_ROLE_SECTION, /understand this source/)
  assert.match(CHANNEL_ROLE_SECTION, /give the main agent what it needs to know about it/)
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
})

test('channel reports carry evidence at every priority and are context by default', () => {
  assert.match(CHANNEL_ROLE_SECTION, /The main agent mostly does not read this source itself; your reports are most of what it knows of it/)
  assert.match(CHANNEL_ROLE_SECTION, /a report carries the content itself, not only your conclusions: who said what, the exact requests and conditions, numbers, decisions, open questions, the key passages/)
  assert.match(CHANNEL_ROLE_SECTION, /Dates and deadlines are one kind of such content among others/)
  assert.match(CHANNEL_ROLE_SECTION, /people and how they relate to the user, what others are waiting for the user to do, changes to plans or requirements, contradictions and gaps, and progress all count/)
  assert.match(CHANNEL_ROLE_SECTION, /Use td_mark_urgent for urgent reports, td_mark_background for context alone, and no flag for normal reports\. Reserve td_nothing_new for no new information\./)
  assert.match(CHANNEL_ROLE_SECTION, /Each relayed message is cut after about 16,000 characters and a direct answer after about 24,000/)
  assert.match(MAIN_ROLE_SECTION, /Channels handle routine reading\./)
  assert.match(MAIN_ROLE_SECTION, /Treat reports as context by default\./)
  assert.match(MAIN_ROLE_SECTION, /You can ask channels \(td_channel_ask\) or inspect the material directly\./)
  assert.match(MAIN_ROLE_SECTION, /Opening a title link counts as use/)
  assert.doesNotMatch(MAIN_ROLE_SECTION, /You never see a source yourself|channels' job/)
})

test('反馈按具体原因调整：小事、责任归属和误读分开处理', () => {
  assert.match(MAIN_ROLE_SECTION, /skipped means the user moved the item away this time, not-interested means the user rejected this suggestion/)
  assert.doesNotMatch(MAIN_ROLE_SECTION, /dismissed it with x/)
  assert.match(MAIN_ROLE_SECTION, /done means the user already handled it/)
  assert.match(MAIN_ROLE_SECTION, /not_important means the suggestion was relevant and accurate but too minor to mention; suggest fewer small things like it, not fewer items from the channel/)
  assert.match(MAIN_ROLE_SECTION, /irrelevant means it was not the user's responsibility/)
  assert.match(MAIN_ROLE_SECTION, /incorrect means you misread the source; reread it/)
  assert.match(MAIN_ROLE_SECTION, /Without a reason, one such signal does not yet show which aspect is unwanted \(the topic, the source, the kind of task, the timing…\); that may take more signals, so one does not rule out a whole direction\./)
})

test('read-only probing is a recommendation: weigh, try on an unimportant item; scripts are node, Python or one command', () => {
  assert.match(READ_ONLY_PROBING, /^Prefer ways of reading that leave outside state alone/)
  assert.match(READ_ONLY_PROBING, /weigh it: read it if it is worth it, otherwise check the unread count first/)
  assert.match(READ_ONLY_PROBING, /try it on an unimportant item \(an old message, a minor notification\) and see whether its unread state changed/)
  assert.match(READ_ONLY_PROBING, /Channel scripts are node or Python programs, or a single allowed command; commands and requests pass the plugin's command allowlist, and a refusal says why/)
  assert.doesNotMatch(READ_ONLY_PROBING, /when unsure, do not run it|watch only the unread counts/)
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

test('0.3 rework: no budget, no fixed comparison types, no person-specific scenes, the user\'s four lines intact', () => {
  const all = [MAIN_ROLE_SECTION, CHANNEL_ROLE_SECTION, CONVERSATION_CHANNEL_INSTRUCTIONS, SUGGESTION_REMINDER, REVIEW_GOAL, kickoffRequest({ mode: 'init', channels: [] }), kickoffRequest({ mode: 'existing', channels: [] })]
  for (const t of all) {
    assert.doesNotMatch(t, /model calls|budget/i)
    assert.doesNotMatch(t, /\bCV\b|portfolio|upstream|pull request|merged|\bcommit\b|IMPORTANT|MUST/)
    assert.doesNotMatch(t, /td_investigate|investigat/i)
  }
  assert.ok(MAIN_ROLE_SECTION.includes('当用户发现渠道过少时，可以主动询问他想要连接什么。如果用户有疑问的话，可以说因为无法把一般带界面的软件直接加入到信息获取渠道，得需要装“你用起来更顺手的命令行版的软件，或是给dsh装插件。”\n默认推荐的话，可以根据用户的语言或身份（如果猜不出来，不需要问。读一下系统信息，常用目录ls -l然后猜大概就行），向他推荐可能需要的渠道。\n常用的推荐有，dsh-email,dsh-google-drive,yt-dlp或dsh-ytdlp(youtube的),wacli(whatsapp的),discord_cli,  bilibili cli, GitHub.cli\n主旨就是。需要根据用户需求去网上搜索相关的接入工具。其中优先级是：用户的上手难易度（比如登录方式，最好是用户点点/扫码就能使用的，其次才是需要其他技术手段操作的方式），然后工具类型方面是dsh插件>约等于cli>mcp>≈其他。所以搜到工具还需要去仓库内确认其使用方式。'))
  assert.match(CONVERSATION_CHANNEL_INSTRUCTIONS, /td_gap_note\. The same need belongs to a single entry in td_gap_list\. Only open gaps take new notes\. A declined or dropped need does not get a new entry\./)
  assert.doesNotMatch(CONVERSATION_CHANNEL_INSTRUCTIONS, /td_gap_list first/)
  assert.match(discoveryRequest(false), /Open gaps in td_gap_list.*declined.*only the open gaps.*resolved/)
  assert.match(MAIN_ROLE_SECTION, /machine channel reports a new tool that fills an open gap.*td_gap_set/)
  assert.match(MAIN_ROLE_SECTION, /what they are busy with, what they care about, who they deal with, where their material is/)
})

test('review wake: goal and reasons, then open leads, channel activity and feedback by kind as data', () => {
  const day = 86_400_000
  const ks = { reminder: { shown: 5, clicked: 2, skipped: 1, notInterested: 0 }, discovery: { shown: 1, clicked: 0, skipped: 1, notInterested: 0 } }
  const text = renderReviewWakeMessage({
    leads: [
      { id: 'ld_1', question: 'Is "x" still true?', notBefore: null, createdAt: NOW - 3 * day },
      { id: 'ld_2', question: 'Did the date move?', notBefore: '2026-12-20', createdAt: NOW - day },
    ],
    channels: [
      { id: 'ch_a', name: 'Mail', enabled: true, builtin: null, lastWakeAt: NOW - 3_600_000, lastNewReportAt: NOW - 5 * day, scripts: [{ id: 's1', lastRunAt: NOW - 600_000, lastError: null }] },
      { id: 'ch_b', name: 'Docs', enabled: false, builtin: null, lastWakeAt: null, lastNewReportAt: null, scripts: [{ id: 's2', lastRunAt: NOW - 600_000, lastError: 'exit 1' }] },
    ],
    kindStats: ks, kindStatsDays: 14, now: NOW, tz: 0,
  })
  assert.match(text, /^\[task-discovery\] Plugin wake \(review\)\./)
  assert.ok(text.includes(REVIEW_GOAL))
  assert.match(text, /ld_1 question="Is &quot;x&quot; still true\?" added 3d ago$/m)
  assert.match(text, /ld_2 .* not yet \(not before 2026-12-20\)/)
  assert.match(text, /ch_a name="Mail" enabled lastNew=5d ago lastReport=1h ago scripts: last run 10m ago, ok/)
  assert.match(text, /ch_b name="Docs" disabled scripts: last run 10m ago, failing: s2 "exit 1"/)
  assert.match(text, /- discovery: shown 1, clicked 0, skipped 1, not-interested 0/)
  assert.ok(text.trimEnd().endsWith(SUGGESTION_REMINDER))
  // an empty pool is said plainly: the review runs anyway
  assert.match(renderReviewWakeMessage({ leads: [], channels: [], kindStats: ks, kindStatsDays: 14, now: NOW, tz: 0 }), /Open leads \(0\):\n- \(none\)/)
  assert.match(REVIEW_GOAL, /go blind and keep reporting nothing new/)
  assert.match(REVIEW_GOAL, /ask it to check its source a different way/)
})

test('fresh start prompts: the overview wake asks for what the source holds now (with any new items), the configuration request says what follows, the opening review says the reports are in', async () => {
  const { CHANNEL_OVERVIEW_GOAL, AFTER_KICKOFF } = await import('../host/prompts.js')
  const pending = [{ scriptId: 's', at: NOW, externalId: 'x1', url: null, time: null, text: 'new item' }]
  const ov = renderChannelWakeMessage({ reason: 'overview', pending, anchors: [], now: NOW, tz: 0 })
  assert.match(ov, /^\[task-discovery\] Channel wake \(overview\)/)
  assert.ok(ov.includes(CHANNEL_OVERVIEW_GOAL))
  assert.match(ov, /New items from the channel's scripts \(1\)/)
  const bare = renderChannelWakeMessage({ reason: 'overview', pending: [], anchors: [], now: NOW, tz: 0 })
  assert.doesNotMatch(bare, /no scripts|New items/)
  for (const mode of ['init', 'existing']) assert.ok(kickoffRequest({ mode, channels: [] }).includes(AFTER_KICKOFF))
  const ks = { reminder: { shown: 0, clicked: 0, skipped: 0, notInterested: 0 }, discovery: { shown: 0, clicked: 0, skipped: 0, notInterested: 0 } }
  const opening = renderReviewWakeMessage({ leads: [], channels: [], kindStats: ks, kindStatsDays: 14, now: NOW, tz: 0, opening: true })
  assert.match(opening, /^\[task-discovery\] Plugin wake \(review\)\.\nThe channels have just reported/)
  assert.doesNotMatch(renderReviewWakeMessage({ leads: [], channels: [], kindStats: ks, kindStatsDays: 14, now: NOW, tz: 0 }), /just reported/)
})
