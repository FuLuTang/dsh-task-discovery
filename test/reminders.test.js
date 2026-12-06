// Rules where they are used (CONTRACT §17): the writing / set-up rules live once, in the tool
// descriptions; the Host's checks add reminders to tool results only when they fire.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStore, createMemoryBackend } from '../host/store.js'
import { createConfigService, storeConfigBackend } from '../host/config.js'
import * as ops from '../host/ops.js'
import { mainToolSpecs } from '../host/tools-main.js'
import { MAIN_ROLE_SECTION, CHANNEL_ROLE_SECTION, renderChannelAskMessage, renderRelayMessage, renderMainWakeMessage, SCRIPT_BLOCKED_LEAD, SUGGESTION_REMINDER } from '../host/prompts.js'
import { relativeDateWords, eventReminders, channelReminders, runScriptsReminders, cliRuleReminders, notesReminders, REMINDERS_NOTE } from '../host/core/reminders.js'

const NOW = Date.UTC(2026, 11, 7, 12)
const GOOD_TITLE = 'Hand in [TP5A](https://cours.example.org/mod/assign/view.php?id=77958) by Tuesday 12-08'
const GOOD_PROMPT = 'The TP5A assignment is due Tuesday 2026-12-08 23:59 (checked 2026-12-07 on https://cours.example.org/mod/assign/view.php?id=77958, read by the school mail channel).'

async function setup({ userTurn = false, language = null, dir = '/ws' } = {}) {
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
    language: () => language,
    channelDirs: (id) => ({ scripts: join(dir, 'channels', id, 'scripts'), state: join(dir, 'channels', id, 'state') }),
    ensureChannelDirs: async () => {},
    runChannelScripts: async () => [{ scriptId: 's1', ok: true, evaluation: { pending: [{ externalId: 'a', url: 'https://x/a' }, { externalId: 'b', url: null }] } }],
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

test('writing rules live in td_event_create, verbatim; the role section only points there', async () => {
  const { spec } = await setup()
  const c = spec('td_event_create')
  assert.ok(c.description.includes(`Writing a suggestion:
- Keep separate tasks in separate suggestions where you can.
- Title links go where the fact lives, where you can: the source, the page of the plugin it came through, the matching conversation in another workspace, or the web address a person would normally open, composed even when the content reached this machine another way. Avoid links into conversations of the plugin's own workspace (the main conversation and the channel conversations): those are where agents process reports.
- Dates: prefer the weekday or the date (with the month or year when needed); use yesterday / today / tomorrow sparingly, since a suggestion stays up for days and they soon read wrong.
- The prompt is self-contained, says when its facts were verified, and says as precisely as it can where on this machine they came from (how they were obtained, where to find them again).
- A channel may misread what a message means: before suggesting what it found, try to confirm it yourself, from the original item or another way. A confirmed one can rank a little higher; one you cannot confirm is suggested or not on your own judgement, as usual.`))
  assert.equal(c.parameters.title.description, 'One short line (at most 200 visible characters; link targets do not count). Links: [text](https://…) or [text](dsh://session/<sessionId>) (opens the conversation, not a message; session ids come from td_sessions_changed, td_session_tail, td_channel_list); percent-encode spaces and parentheses; other targets stay plain text.')
  assert.equal(c.parameters.prompt.description, 'Pasted into the input on click; see Writing a suggestion.')
  assert.equal(spec('td_event_update').description, 'Edit an active event; also marks it verified now. Writing rules and reminders as in td_event_create.')
  assert.match(MAIN_ROLE_SECTION, /\nWriting suggestions and setting up channels: the rules are in td_event_create and td_channel_upsert\.\n/)
  assert.match(MAIN_ROLE_SECTION, /- Event: one suggestion with a title \(the line the user sees, with inline links\), a prompt \(pasted on click\) and optionally an anchor \(the external object it tracks\)\.\n/)
  for (const moved of [/One task per suggestion/, /yesterday \/ today \/ tomorrow/, /where the fact lives/, /Checking before suggesting/, /Equipping a channel/, /Noticing changes/, /Trying a channel/, /Blocked scripts:/, /a new project is not a new channel/, /respect that choice/, /at most 20000 characters/, /Add a narrow rule with td_cli_allow/]) {
    assert.doesNotMatch(MAIN_ROLE_SECTION, moved, `moved out of the role section: ${moved}`)
  }
})

test('channel set-up, allowlist and notes rules live in their tools, verbatim', async () => {
  const { spec } = await setup()
  const u = spec('td_channel_upsert')
  assert.ok(u.description.endsWith(`Setting up a channel:
- One source per channel, usually one account or store; a new project is not a new channel.
- Give it the tools its content needs (PDF or Office documents, images, archives, web pages, JSON or HTML), or shell with a converter on this machine; the file-reading tool reads text only.
- Scripts notice when an item changes, not only that it exists: at least modification time, size, version or revision id, better what was added; no full copies needed.
- After changing scripts, instructions or tools, try it: td_channel_run_scripts with wake, then read the report.`))
  assert.equal(u.parameters.tools.description, 'Tool names the channel conversation may use. null = no limit, which sends all 200+ host tool definitions with every model call; prefer a short list such as ["read","grep","web_fetch"].')
  assert.equal(u.parameters.enabled.description, 'Switch the channel on or off; recorded as switched by you. A channel the user switched (enabledBy user in td_channel_list) is changed only when the user asks here. A disabled channel keeps its conversation and settings but does not run.')
  assert.equal(spec('td_cli_allow').description, "Add a rule to the command allowlist: a regular expression over a whole command part (one command between ; && || |). Add one once you have checked that every command it matches leaves outside state unchanged (read/unread flags, notifications, remote data, the user's files); some reads change state on the server, as fetching a list can clear its unread count. Keep the pattern narrow and give the reason; while a command's effect is unclear, tell the channel and suggest another way to read. The user sees every rule in the admin page and can remove it.")
  assert.doesNotMatch(spec('td_cli_allow').description, /When unsure, add nothing/)
  assert.equal(spec('td_notes_write').description, "Replace your notes (at most 20000 characters; shown to you on every turn). They hold what you know about the user's projects, plans, who does what and deadlines, each with its source and the date it was last verified; what you leave out is gone.")
  // Channel side: citing sources moved into the question; the refusal text already tells a channel how to ask.
  assert.match(renderChannelAskMessage({ question: 'Q?', remainingBudget: 9 }), /Quote or cite what the answer rests on \(links, file paths, ids\) and say when you read it\./)
  assert.doesNotMatch(CHANNEL_ROLE_SECTION, /Answers to the main agent's questions|A command refused by the allowlist can be requested/)
  // The script-blocked notice carries what the role section said about it.
  const msg = renderRelayMessage({ relays: [{ id: 'r', kind: 'script-blocked', channelId: 'c', name: 'C', at: NOW, text: 'refused: curl -X POST', origin: 'plugin' }], lang: 'en', tz: 0 })
  assert.ok(msg.includes(SCRIPT_BLOCKED_LEAD))
  assert.equal(SCRIPT_BLOCKED_LEAD, 'A channel script was stopped by the command allowlist (each such stop is reported once, again only after the script, the command or the rules change). You decide whether to allow the command (td_cli_allow) or change the script.')
  assert.ok(!renderRelayMessage({ relays: [{ id: 'r', channelId: 'c', name: 'C', at: NOW, text: 'x', origin: 'plugin' }], lang: 'en', tz: 0 }).includes(SCRIPT_BLOCKED_LEAD))
})

test('relative dates in eight languages; link targets and look-alikes are not hits', () => {
  const cases = [
    ['明早 08:00 评审', ['明早']], ['今晚交分析结果', ['今晚']], ['昨天的会议', ['昨天']],
    ['明日までに提出', ['明日']], ['一昨日のメール', ['一昨日']], ['明後日の会議', ['明後日']],
    ['Meeting tomorrow at 9', ['tomorrow']], ["Today's review", ['Today']], ['this evening', ['this evening']],
    ['Abgabe morgen um 9', ['morgen']], ['übermorgen frei', ['übermorgen']],
    ['entrega mañana', ['mañana']], ['hoy a las 9', ['hoy']],
    ["rendu aujourd'hui", ["aujourd'hui"]], ['réunion demain', ['demain']],
    ['entrega amanhã', ['amanhã']], ['ontem à noite', ['ontem']],
    ['сдать завтра', ['завтра']], ['сегодня в 9', ['сегодня']],
  ]
  for (const [text, want] of cases) assert.deepEqual(relativeDateWords(text), want, text)
  for (const text of ['Montag 12-07', 'Guten Morgen', 'todayish', 'hierarchy', 'Hoya', 'the [link](https://x/today) here', '周一 12-07 交作业', 'Monday 7 December']) {
    assert.deepEqual(relativeDateWords(text), [], text)
  }
})

test('suggestion reminders: each check fires on its own and not on a good draft', () => {
  assert.deepEqual(eventReminders({ title: GOOD_TITLE, prompt: GOOD_PROMPT, language: 'en' }), [])
  const rel = eventReminders({ title: GOOD_TITLE.replace('by Tuesday 12-08', 'tomorrow'), prompt: GOOD_PROMPT })
  assert.deepEqual(rel, ['The title ("tomorrow") looks like a relative date; a suggestion stays up for days, so prefer the weekday or the date.'])
  assert.match(eventReminders({ title: GOOD_TITLE, prompt: `${GOOD_PROMPT} 明早再看` })[0], /^The prompt \("明早"\) looks like a relative date/)
  assert.deepEqual(eventReminders({ title: 'Hand in TP5A by Tuesday 12-08', prompt: GOOD_PROMPT }), ["The title has no link to where its facts live (the source, the page of the plugin it came through, a conversation in another workspace or the web address a person would open)."])
  assert.deepEqual(eventReminders({ title: 'See [report](dsh://session/s_ch)', prompt: GOOD_PROMPT, ownSessionIds: ['s_ch'] }), ["Every title link opens one of the plugin's own conversations (channel or main); link where the fact lives instead."])
  assert.deepEqual(eventReminders({ title: 'See [it](dsh://session/s_user)', prompt: GOOD_PROMPT, ownSessionIds: ['s_ch'] }), [])
  assert.deepEqual(eventReminders({ title: GOOD_TITLE, prompt: 'The assignment is due Tuesday 2026-12-08.' }), ['The prompt names no link, file path or id: say as precisely as you can where on this machine its facts came from (how they were obtained, where to find them again).'])
  assert.deepEqual(eventReminders({ title: GOOD_TITLE, prompt: 'Read on https://cours.example.org/x by the mail channel.' }), ['The prompt has no date: say when its facts were verified.'])
  for (const p of ['see ~/Documents/plan.md, checked 12-07', 'PR #24, checked 2026-12-07', '12月7日 核实，路径 /home/u/a.txt']) assert.deepEqual(eventReminders({ title: GOOD_TITLE, prompt: p }), [], p)
  assert.deepEqual(eventReminders({ title: GOOD_TITLE, prompt: GOOD_PROMPT, language: 'zh' }), ['The title does not look written in the output language (zh).'])
  assert.deepEqual(eventReminders({ title: '周二 12-08 交 [TP5A](https://x/a)', prompt: GOOD_PROMPT, language: 'zh' }), [])
  assert.deepEqual(eventReminders({ title: GOOD_TITLE, prompt: GOOD_PROMPT, language: 'fr' }), [], 'only scripts that can be told apart are checked')
})

test('td_event_create / td_event_update carry reminders only when a check fires', async () => {
  const { tool } = await setup({ language: 'en' })
  const good = JSON.parse(await tool('td_event_create')({ scope: 'global', title: GOOD_TITLE, prompt: GOOD_PROMPT, channelId: 'conversation' }))
  assert.equal(good.created, true)
  assert.equal(good.reminders, undefined)
  const bad = JSON.parse(await tool('td_event_create')({ scope: 'global', title: 'Review tomorrow', prompt: GOOD_PROMPT, channelId: 'conversation' }))
  assert.equal(bad.created, true, 'not blocked')
  assert.equal(bad.reminders.length, 2)
  assert.equal(bad.remindersNote, REMINDERS_NOTE)
  const upd = JSON.parse(await tool('td_event_update')({ id: bad.event.id, title: GOOD_TITLE }))
  assert.equal(upd.reminders, undefined, 'the merged event is checked')
  const iconOnly = JSON.parse(await tool('td_event_update')({ id: bad.event.id, icon: 'mail' }))
  assert.equal(iconOnly.reminders, undefined, 'no text change, no check')
})

test('channel switched by the user: refused in a plugin turn, reminded in the user\'s turn', async () => {
  for (const userTurn of [false, true]) {
    const { store, tool } = await setup({ userTurn })
    const created = JSON.parse(await tool('td_channel_upsert')({ name: 'Mail', instructions: 'watch', tools: ['read'] }))
    const id = created.channel.id
    await ops.updateChannelOp(store, { id, body: { enabled: false }, actor: 'ui' })
    assert.equal(store.getChannel(id).enabledBy, 'user')
    if (!userTurn) {
      await assert.rejects(tool('td_channel_upsert')({ id, enabled: true }), /The user switched this channel off in the admin page \(enabledBy user\); in a turn the user did not start, only the user changes that\. Nothing was changed\./)
      assert.equal(store.getChannel(id).enabled, false)
      // Other fields, or the same switch value, are not refused.
      JSON.parse(await tool('td_channel_upsert')({ id, enabled: false, instructions: 'watch more' }))
    } else {
      const r = JSON.parse(await tool('td_channel_upsert')({ id, enabled: true }))
      assert.equal(store.getChannel(id).enabled, true)
      assert.ok(r.reminders.includes("The user had switched this channel off; changed because this turn is the user's — make sure they asked for it."))
    }
  }
})

test('td_channel_delete: refused in a plugin turn, done with a reminder in the user\'s turn', async () => {
  const plugin = await setup({ userTurn: false })
  const id = JSON.parse(await plugin.tool('td_channel_upsert')({ name: 'X', instructions: 'x', tools: ['read'] })).channel.id
  await assert.rejects(plugin.tool('td_channel_delete')({ id }), /Channels are deleted only at the user's request, and this turn was not started by the user\. Nothing was deleted; note it and ask the user\./)
  assert.deepEqual(plugin.deleted, [])
  const user = await setup({ userTurn: true })
  const id2 = JSON.parse(await user.tool('td_channel_upsert')({ name: 'X', instructions: 'x', tools: ['read'] })).channel.id
  const r = JSON.parse(await user.tool('td_channel_delete')({ id: id2 }))
  assert.equal(r.deleted, true)
  assert.deepEqual(r.reminders, ['Deleted in a turn the user started: make sure the user asked for it.'])
})

test('channel upsert reminders: no instructions, tools null, missing script file, try it after a change', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'td-rem-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const { tool } = await setup({ dir })
  const a = JSON.parse(await tool('td_channel_upsert')({ name: 'A' }))
  assert.deepEqual(a.reminders, [
    'The channel has no instructions: say what it watches and what its conversation should report.',
    'tools is null: the channel conversation receives all 200+ host tool definitions with every model call; a short list is cheaper.',
  ])
  const id = a.channel.id
  const b = JSON.parse(await tool('td_channel_upsert')({ id, instructions: 'watch', tools: ['read'], scripts: [{ argv: ['node', 'scripts/check.mjs'] }] }))
  assert.deepEqual(b.reminders, [
    'Script file not found in the channel directory: scripts/check.mjs. Write it there before the next round.',
    'Try it: td_channel_run_scripts with wake, then read the report it relays.',
  ])
  await mkdir(join(dir, 'channels', id, 'scripts'), { recursive: true })
  await writeFile(join(dir, 'channels', id, 'scripts', 'check.mjs'), 'console.log("{}")')
  const c = JSON.parse(await tool('td_channel_upsert')({ id, scripts: [{ argv: ['node', 'scripts/check.mjs'] }] }))
  assert.deepEqual(c.reminders, ['Try it: td_channel_run_scripts with wake, then read the report it relays.'])
  const d = JSON.parse(await tool('td_channel_upsert')({ id, name: 'A2', minWakeIntervalMin: 5 }))
  assert.equal(d.reminders, undefined, 'a rename asks for nothing')
  assert.deepEqual(channelReminders({ created: false, body: { scripts: [] }, channel: { enabled: false, tools: ['read'], instructions: 'x', scripts: [] } }), [], 'a disabled channel is not tried')
})

test('run-scripts, allowlist and notes reminders', async () => {
  const { tool, store } = await setup()
  const run = JSON.parse(await tool('td_channel_run_scripts')({ id: 'conversation' }))
  assert.deepEqual(run.reminders, ['1 of 2 items carry no url: suggestions built on them cannot link to the item.'])
  assert.deepEqual(runScriptsReminders([{ evaluation: { pending: [{ url: 'https://a' }] } }]), [])
  assert.deepEqual(cliRuleReminders('bili feed notifications( --[a-z-]+)*'), [])
  assert.deepEqual(cliRuleReminders('git [a-z]+( .*)?'), ['The rule also matches commands that change state: "git push", "git push origin main", "git commit -m x", "git reset --hard". Narrow it if that was not meant.'])
  const allowed = JSON.parse(await tool('td_cli_allow')({ pattern: 'gh (api|issue|pr)( .*)?', reason: 'reads' }))
  assert.equal(allowed.added, true)
  assert.match(allowed.reminders[0], /"gh api -X DELETE repos\/o\/r", "gh issue close 1", "gh pr merge 1"/)
  assert.deepEqual(notesReminders('', 'x'.repeat(18_000)), [])
  assert.deepEqual(notesReminders('', 'x'.repeat(18_001)), ['The notes are 18001 of 20000 characters; keep what still matters and drop the rest.'])
  assert.deepEqual(notesReminders('x'.repeat(1000), 'x'.repeat(499)), ['The notes shrank from 1000 to 499 characters; this call replaces them entirely, so what you left out is gone.'])
  assert.deepEqual(notesReminders('x'.repeat(300), 'x'), [], 'short notes may be rewritten freely')
  assert.equal(await tool('td_notes_write')({ text: 'x'.repeat(800) }), 'saved (800 chars)')
  const shrunk = JSON.parse(await tool('td_notes_write')({ text: 'short' }))
  assert.equal(shrunk.saved, true)
  assert.match(shrunk.reminders[0], /shrank from 800 to 5 characters/)
  assert.equal(store.getState().notes, 'short')
})

test('every main wake and every relay with a channel report ends with the short suggestion reminder', () => {
  assert.equal(SUGGESTION_REMINDER, 'Before creating or changing suggestions: separate tasks apart; the weekday or the date rather than yesterday / today / tomorrow; title links go where the fact lives, not into this plugin\'s conversations (td_event_create lists all rules).')
  assert.ok(SUGGESTION_REMINDER.length <= 250)
  const wakeContext = { trigger: 'feedback', reports: [], feedback: [], involved: [] }
  for (const args of [{ source: 'feedback' }, { source: 'discovery', firstDiscovery: true }, { source: 'report', kickoff: { mode: 'init', channels: [] } }]) {
    const msg = renderMainWakeMessage({ wakeContext, firstDiscovery: false, tz: 0, ...args })
    assert.ok(msg.endsWith(`\n\n${SUGGESTION_REMINDER}`), args.source)
  }
  const report = renderRelayMessage({ relays: [{ id: 'r', channelId: 'c', name: 'C', at: NOW, text: 'x', origin: 'plugin' }], lang: 'en', tz: 0 })
  assert.ok(report.endsWith(`\n${SUGGESTION_REMINDER}`))
  const blocked = renderRelayMessage({ relays: [{ id: 'r', kind: 'script-blocked', channelId: 'c', name: 'C', at: NOW, text: 'refused', origin: 'plugin' }], lang: 'en', tz: 0 })
  assert.ok(!blocked.includes(SUGGESTION_REMINDER), 'a script-blocked notice alone asks for no suggestion')
})
