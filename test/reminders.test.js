// Rules where they are used (CONTRACT §17): the writing / set-up rules live once, in the tool
// descriptions; the Host's two checks (tools null, broad allowlist rules) add reminders to tool
// results only when they fire.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { createStore, createMemoryBackend } from '../host/store.js'
import { createConfigService, storeConfigBackend } from '../host/config.js'
import * as ops from '../host/ops.js'
import { mainToolSpecs } from '../host/tools-main.js'
import { MAIN_ROLE_SECTION, CHANNEL_ROLE_SECTION, renderChannelAskMessage, renderRelayMessage, renderMainWakeMessage, SCRIPT_BLOCKED_LEAD, SUGGESTION_REMINDER, renderSourcesContext } from '../host/prompts.js'
import { channelReminders, cliRuleReminders, HOW_TO_USE_REMINDER, REMINDERS_NOTE } from '../host/core/reminders.js'

const NOW = Date.UTC(2026, 11, 7, 12)
const TITLE = 'Hand in [TP5A](https://cours.example.org/mod/assign/view.php?id=77958) by Tuesday 12-08'
const PROMPT = 'The TP5A assignment is due Tuesday 2026-12-08 23:59 (checked 2026-12-07 on https://cours.example.org/mod/assign/view.php?id=77958, read by the school mail channel).'

async function setup({ userTurn = false, dir = '/ws' } = {}) {
  const store = createStore({ backend: createMemoryBackend({ config: { listCap: 5 } }), now: () => NOW })
  await store.load()
  await ops.ensureBuiltinChannelsOp(store)
  await ops.syncWorkspacesOp(store, { workspaces: [{ id: 'w1' }] })
  const config = createConfigService({ backend: storeConfigBackend(store) })
  let n = 0
  const deleted = []
  const specs = mainToolSpecs({
    store, config, now: () => NOW, tz: 0, newId: (p) => `${p}_${++n}`,
    turnSource: () => (userTurn ? 'user' : 'report'),
    isUserTurn: () => userTurn,
    channelDirs: (id) => ({ scripts: join(dir, 'channels', id, 'scripts'), state: join(dir, 'channels', id, 'state') }),
    ensureChannelDirs: async () => {},
    ensureChannelSession: async (id) => `s_${id}`,
    runChannelScripts: async () => [{ scriptId: 's1', ok: true, evaluation: { pending: [{ externalId: 'b', url: null }] } }],
    trialWake: () => ({ woken: false, reason: 'nothing' }),
    channelSessionState: () => 'none',
    listTools: () => [],
    deleteChannel: async (id) => { deleted.push(id); return { ok: true, archived: true, filesRemoved: true, moved: 0 } },
    listWorkspaces: () => [{ id: 'w1', path: '/p', title: 'P' }],
    conversation: () => null,
  })
  const spec = (name) => specs.find((s) => s.name === name)
  const tool = (name) => async (args) => spec(name).execute(args, {})
  return { store, tool, spec, deleted }
}

test('writing rules live on the suggestion tools and their fields; the role section does not repeat them', async () => {
  const { spec } = await setup()
  const c = spec('td_event_create')
  for (const rule of [/One suggestion per task/, /a weekday is enough within a week; use a date beyond it/, /Avoid relative dates/, /rewrite the title and detail from scratch/, /Verify uncertain claims against the original or another reliable source/]) {
    assert.match(c.description, rule)
  }
  assert.doesNotMatch(c.parameters.title.description, /200 visible characters/)
  assert.match(c.parameters.title.description, /relevant conversation whenever there is one, even in the same workspace/)
  assert.match(c.parameters.title.description, /Never link to this plugin's main or channel conversations/)
  assert.match(c.parameters.title.description, /dsh:\/\/session\/<sessionId>/)
  assert.match(c.parameters.prompt.description, /when the facts were checked/)
  assert.match(c.parameters.prompt.description, /go here, and only here/)
  assert.match(c.parameters.detail.description, /already shows the source channel and the verification date/)
  assert.deepEqual(Object.keys(c.parameters).slice(1, 4), ['prompt', 'detail', 'title'], 'the prompt is written before the text for the user')
  assert.match(spec('td_event_update').description, /rewrite the title and detail from scratch/)
  assert.match(MAIN_ROLE_SECTION, /Setting up channels: the rules are in td_channel_upsert/)
  for (const moved of [/One task per suggestion/, /yesterday \/ today \/ tomorrow/, /where the fact lives/, /Checking before suggesting/, /Equipping a channel/, /Noticing changes/, /Trying a channel/, /Blocked scripts:/, /a new project is not a new channel/, /respect that choice/, /at most 20000 characters/, /Add a narrow rule with td_cli_allow/]) {
    assert.doesNotMatch(MAIN_ROLE_SECTION, moved, `moved out of the role section: ${moved}`)
  }
})

test('channel set-up, allowlist and notes rules live in their tools', async () => {
  const { spec } = await setup()
  const u = spec('td_channel_upsert')
  for (const rule of [/\nSetting up a channel:\n/, /a new project is not a new channel/, /the tools its content needs/, /Scripts notice when an item changes/, /try it: td_channel_run_scripts with wake/]) {
    assert.match(u.description, rule)
  }
  assert.match(u.parameters.tools.description, /null = no limit, which sends all 200\+ host tool definitions/)
  assert.match(u.parameters.enabled.description, /changed only when the user asks here/)
  assert.match(spec('td_cli_allow').description, /leaves outside state unchanged/)
  assert.match(spec('td_cli_allow').description, /Keep the pattern narrow and give the reason/)
  assert.doesNotMatch(spec('td_cli_allow').description, /When unsure, add nothing/)
  assert.match(spec('td_notes_write').description, /at most 20000 characters/)
  assert.match(spec('td_notes_write').description, /what you leave out is gone/)
  // Channel side: citing sources moved into the question; the refusal text already tells a channel how to ask.
  assert.match(renderChannelAskMessage({ question: 'Q?', remainingBudget: 9 }), /Quote or cite what the answer rests on/)
  assert.doesNotMatch(CHANNEL_ROLE_SECTION, /Answers to the main agent's questions|A command refused by the allowlist can be requested/)
  // The script-blocked notice carries what the role section said about it.
  const msg = renderRelayMessage({ relays: [{ id: 'r', kind: 'script-blocked', channelId: 'c', name: 'C', at: NOW, text: 'refused: curl -X POST', origin: 'plugin' }], tz: 0 })
  assert.ok(msg.includes(SCRIPT_BLOCKED_LEAD))
  assert.match(SCRIPT_BLOCKED_LEAD, /reported once/)
  assert.match(SCRIPT_BLOCKED_LEAD, /td_cli_allow/)
  assert.ok(!renderRelayMessage({ relays: [{ id: 'r', channelId: 'c', name: 'C', at: NOW, text: 'x', origin: 'plugin' }], tz: 0 }).includes(SCRIPT_BLOCKED_LEAD))
})

test('suggestions are not checked in code: the writing rules are prompt text only', async () => {
  const { tool } = await setup()
  const created = JSON.parse(await tool('td_event_create')({ scope: 'global', title: 'Review the report tomorrow', prompt: 'Look at it.', channelId: 'conversation' }))
  assert.equal(created.created, true)
  assert.equal(created.reminders, undefined)
  const upd = JSON.parse(await tool('td_event_update')({ id: created.event.id, title: TITLE, prompt: PROMPT }))
  assert.equal(upd.updated, true)
  assert.equal(upd.reminders, undefined)
})

test('channel switched by the user: refused in a plugin turn, done in the user\'s turn', async () => {
  for (const userTurn of [false, true]) {
    const { store, tool } = await setup({ userTurn })
    const created = JSON.parse(await tool('td_channel_upsert')({ name: 'Mail', instructions: 'watch', howToUse: 'mail: `mail list`', tools: ['read'] }))
    const id = created.channel.id
    await ops.updateChannelOp(store, { id, body: { enabled: false }, actor: 'ui' })
    assert.equal(store.getChannel(id).enabledBy, 'user')
    if (!userTurn) {
      await assert.rejects(tool('td_channel_upsert')({ id, enabled: true }), /enabledBy user.*Nothing was changed/)
      assert.equal(store.getChannel(id).enabled, false)
      // Other fields, or the same switch value, are not refused.
      JSON.parse(await tool('td_channel_upsert')({ id, enabled: false, instructions: 'watch more' }))
    } else {
      const r = JSON.parse(await tool('td_channel_upsert')({ id, enabled: true }))
      assert.equal(store.getChannel(id).enabled, true)
      assert.equal(r.reminders, undefined)
    }
  }
})

test('td_channel_delete: refused in a plugin turn, done in the user\'s turn', async () => {
  const plugin = await setup({ userTurn: false })
  const id = JSON.parse(await plugin.tool('td_channel_upsert')({ name: 'X', instructions: 'x', tools: ['read'] })).channel.id
  await assert.rejects(plugin.tool('td_channel_delete')({ id }), /deleted only at the user's request.*Nothing was deleted/)
  assert.deepEqual(plugin.deleted, [])
  const user = await setup({ userTurn: true })
  const id2 = JSON.parse(await user.tool('td_channel_upsert')({ name: 'X', instructions: 'x', tools: ['read'] })).channel.id
  const r = JSON.parse(await user.tool('td_channel_delete')({ id: id2 }))
  assert.equal(r.deleted, true)
  assert.deepEqual(plugin.deleted.concat(user.deleted), [id2])
})

test('channel upsert reminds of tools null and of a missing howToUse', async () => {
  const { tool, store } = await setup()
  const a = JSON.parse(await tool('td_channel_upsert')({ name: 'A' }))
  assert.deepEqual(a.reminders.map((r) => r.slice(0, 13)), ['tools is null', HOW_TO_USE_REMINDER.slice(0, 13)])
  assert.equal(a.reminders[1], '提醒：该渠道未填充[howToUse]字段')
  assert.equal(a.remindersNote, REMINDERS_NOTE)
  const id = a.channel.id
  // The list line and the full view carry the same reminder until the field is filled.
  assert.match(await tool('td_channel_list')({}), new RegExp(`${id} .*提醒：该渠道未填充\\[howToUse\\]字段`))
  assert.equal(JSON.parse(await tool('td_channel_list')({ id })).reminder, HOW_TO_USE_REMINDER)
  const b = JSON.parse(await tool('td_channel_upsert')({ id, instructions: 'watch', howToUse: '  courses and\n deadlines: `moodle courses` ', tools: ['read'], scripts: [{ argv: ['node', 'scripts/check.mjs'] }] }))
  assert.equal(b.reminders, undefined)
  assert.equal(store.getChannel(id).howToUse, 'courses and deadlines: `moodle courses`')
  assert.doesNotMatch(await tool('td_channel_list')({}), new RegExp(`${id} .*howToUse`))
  assert.equal(JSON.parse(await tool('td_channel_list')({ id })).reminder, undefined)
  // The built-in conversation channel has no source of its own to describe.
  assert.deepEqual(channelReminders({ tools: [], builtin: 'conversation', howToUse: '' }), [])
  assert.deepEqual(channelReminders({ tools: [], builtin: 'machine', howToUse: '' }), [])
})

test('run-scripts and notes carry no reminders; a broad allowlist rule does', async () => {
  const { tool, store } = await setup()
  const run = JSON.parse(await tool('td_channel_run_scripts')({ id: 'conversation' }))
  assert.equal(run.reminders, undefined)
  assert.deepEqual(cliRuleReminders('bili feed notifications( --[a-z-]+)*'), [])
  assert.deepEqual(cliRuleReminders('git [a-z]+( .*)?'), ['The rule also matches commands that change state: "git push", "git push origin main", "git commit -m x", "git reset --hard". Narrow it if that was not meant.'])
  const allowed = JSON.parse(await tool('td_cli_allow')({ pattern: 'gh (api|issue|pr)( .*)?', reason: 'reads' }))
  assert.equal(allowed.added, true)
  assert.match(allowed.reminders[0], /"gh api -X DELETE repos\/o\/r", "gh issue close 1", "gh pr merge 1"/)
  assert.equal(await tool('td_notes_write')({ text: 'x'.repeat(800) }), 'saved (800 chars)')
  assert.equal(await tool('td_notes_write')({ text: 'short' }), 'saved (5 chars)')
  assert.equal(store.getState().notes, 'short')
  await assert.rejects(tool('td_notes_write')({ text: 'x'.repeat(20_001) }), /at most 20000/)
})

test('every main wake and every relay with a channel report ends with the short suggestion reminder', () => {
  for (const rule of [/card for someone deciding whether to act/, /the prompt for the agent who will help/, /Avoid relative dates/]) assert.match(SUGGESTION_REMINDER, rule)
  assert.ok(SUGGESTION_REMINDER.length <= 370)
  const wakeContext = { trigger: 'feedback', now: NOW, feedback: [], workspaceLists: {}, dropped: {} }
  for (const args of [{ source: 'feedback' }, { source: 'discovery', firstDiscovery: true }, { source: 'report', kickoff: { mode: 'init', channels: [] } }]) {
    const msg = renderMainWakeMessage({ wakeContext, firstDiscovery: false, tz: 0, ...args })
    assert.ok(msg.endsWith(`\n\n${SUGGESTION_REMINDER}`), args.source)
  }
  const report = renderRelayMessage({ relays: [{ id: 'r', channelId: 'c', name: 'C', at: NOW, text: 'x', origin: 'plugin' }], tz: 0 })
  assert.ok(report.endsWith(`\n${SUGGESTION_REMINDER}`))
  const blocked = renderRelayMessage({ relays: [{ id: 'r', kind: 'script-blocked', channelId: 'c', name: 'C', at: NOW, text: 'refused', origin: 'plugin' }], tz: 0 })
  assert.ok(!blocked.includes(SUGGESTION_REMINDER), 'a script-blocked notice alone asks for no suggestion')
})

test('sources context: enabled channels with a howToUse, one line each; empty otherwise', () => {
  const ch = (name, howToUse, extra = {}) => ({ name, howToUse, enabled: true, deleted: false, builtin: null, ...extra })
  const text = renderSourcesContext([
    ch('Moodle', 'courses and deadlines: `moodle courses`'),
    ch('Mail', ''),
    ch('Old', 'x', { enabled: false }),
    ch('Gone', 'x', { deleted: true }),
    ch('Conversations', 'x', { builtin: 'conversation' }),
    ch('GitHub', 'issues and PRs: `gh`'),
  ])
  assert.deepEqual(text.split('\n').slice(1), ['- Moodle: courses and deadlines: `moodle courses`', '- GitHub: issues and PRs: `gh`'])
  assert.equal(renderSourcesContext([ch('Mail', '')]), '')
  const many = renderSourcesContext(Array.from({ length: 30 }, (_, i) => ch(`S${i}`, 'x'.repeat(290))))
  const rows = many.split('\n').slice(1)
  assert.ok(rows.slice(0, -1).join('\n').length <= 4000, 'listed rows stay within the cap')
  assert.match(rows.at(-1), /^- \(\d+ more sources not listed\)$/)
})

test('relay: the howToUse reminder follows the report of a channel that lacks it, once per channel', () => {
  const r = (id, text) => ({ id: `r_${text}`, channelId: id, name: id, at: 0, text, error: null, origin: 'plugin' })
  const msg = renderRelayMessage({ relays: [r('ch_1', 'a'), r('ch_1', 'b'), r('ch_2', 'c')], tz: 0, missingHowToUse: new Set(['ch_1']) })
  assert.equal(msg.split(HOW_TO_USE_REMINDER).length - 1, 1)
  assert.ok(msg.indexOf(HOW_TO_USE_REMINDER) < msg.indexOf('channel="ch_2"'))
  assert.equal(renderRelayMessage({ relays: [r('ch_1', 'a')], tz: 0 }).includes(HOW_TO_USE_REMINDER), false)
})
