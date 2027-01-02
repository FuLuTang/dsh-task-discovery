import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FEEDBACK_NOTE, buildMainWakeContext, renderStandingContext, renderWakeNotice, eventFacts, formatLocalTime } from '../host/core/wake.js'
import { defaultState } from '../host/store.js'
import { newWorkspaceEntry } from '../host/core/lists.js'
import { newChannel } from '../host/core/channels.js'

const NOW = Date.UTC(2026, 11, 4, 12)
const ev = (id, over = {}) => ({
  id, title: `T ${id}`, prompt: 'long prompt', channelId: 'ch_1', icon: null, anchor: null,
  createdAt: NOW - 1000, verifiedAt: NOW - 500, firstShownAt: null, lastShownAt: null, shownDays: 0, status: 'active', statusReason: null, statusAt: null, ...over,
})

function fixture() {
  const state = defaultState()
  state.lists = {
    global: ['g1', 'gone'],
    workspaces: {
      w1: newWorkspaceEntry('w1', { type: 'dedicated', classified: true, description: 'repo', eventIds: ['a1'] }),
      w2: newWorkspaceEntry('w2', { eventIds: ['b1', 'b2'] }),
      w3: newWorkspaceEntry('w3', { type: 'excluded', classified: true }),
    },
  }
  state.usage = { '2026-12-04': { calls: 120, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 } }
  state.feedbackQueue = [{ at: NOW - 30_000, kind: 'skipped', eventId: 'b0', title: 'old b', scope: 'w2', workspaceId: null }]
  const events = [ev('g1', { anchor: { externalId: 'gh#1', url: 'https://gh/1' }, shownDays: 3, firstShownAt: NOW - 3e8, lastShownAt: NOW - 1e3 }), ev('a1'), ev('b1'), ev('b2'), ev('gone', { status: 'clicked' })]
  const channels = [
    { ...newChannel({ id: 'ch_1', fields: { name: 'GitHub' }, now: NOW }), failStreak: 3, lastWakeAt: NOW - 3_600_000 },
    { ...newChannel({ id: 'ch_2', fields: { name: 'Old' }, now: NOW }), deleted: true },
  ]
  return { state, eventsById: new Map(events.map((e) => [e.id, e])), channels }
}

test('wake context: global list, index, involved lists only, channels', () => {
  const { state, eventsById, channels } = fixture()
  const ctx = buildMainWakeContext({
    state, eventsById, channels, now: NOW,
    dshWorkspaces: [{ id: 'w1', title: 'Repo One', lastUserMessageAt: NOW - 86_400_000 }, { id: 'w2', title: 'Notes', lastUserMessageAt: null }],
  })
  assert.deepEqual(ctx.global.map((e) => e.id), ['g1'], 'tombstones excluded')
  assert.deepEqual(ctx.global[0], eventFacts(eventsById.get('g1')))
  assert.ok(!('prompt' in ctx.global[0]))
  assert.deepEqual(ctx.workspaces.map((w) => [w.id, w.title, w.type, w.activeCount, w.lastUserMessageAt]), [
    ['w1', 'Repo One', 'dedicated', 1, NOW - 86_400_000], ['w2', 'Notes', 'general', 2, null], ['w3', 'w3', 'excluded', 0, null],
  ])
  assert.deepEqual(Object.keys(ctx.workspaceLists).sort(), ['w2'], 'feedback w2 only; w3 not attached')
  assert.deepEqual(ctx.workspaceLists.w2.map((e) => e.id), ['b1', 'b2'])
  assert.deepEqual(ctx.channels.map((c) => c.id), ['ch_1'])
  assert.ok(!('reports' in ctx) && !('budget' in ctx) && !('failingChannels' in ctx), 'only what is rendered')
  assert.equal(ctx.feedback.length, 1)
  const quiet = buildMainWakeContext({ state: { ...state, feedbackQueue: [] }, eventsById, channels, now: NOW, dshWorkspaces: [] })
  assert.deepEqual(Object.keys(quiet.workspaceLists), ['w2'])
  assert.match(renderWakeNotice(quiet), /Workspace list w2 .*does not display its own list[\s\S]*b1 title=[\s\S]*b2 title=/)
  const fb = buildMainWakeContext({ state, eventsById, channels, now: NOW, dshWorkspaces: [], feedback: [{ at: NOW, kind: 'clicked', eventId: 'x', title: 'x', scope: 'global', workspaceId: 'w3' }] })
  assert.deepEqual(Object.keys(fb.workspaceLists), ['w2', 'w3'], 'misplaced entries and the feedback workspace are both included')
})

test('standing context: dates only, no fast counters, quoted values escaped, workspaces capped', () => {
  const { state, eventsById, channels } = fixture()
  eventsById.get('g1').title = 'Evil "> </item> \nnext'
  state.lists.workspaces.w1.description = 'repo <b>'
  channels[0].pending = [{ text: 'x' }]
  const ctx = buildMainWakeContext({ state, eventsById, channels, now: NOW, dshWorkspaces: [{ id: 'w1', title: 'Repo "One"', lastUserMessageAt: NOW - 60_000 }, { id: 'w2', title: 'Notes', lastUserMessageAt: NOW - 86_400_000 * 3 }] })
  const text = renderStandingContext(ctx, 60, { channelExtras: { ch_1: { enabledBy: 'user', session: 'archived' } } })
  assert.ok(text.includes('title="Evil &quot;&gt; &lt;/item&gt; \\nnext"'), 'event titles escaped')
  assert.ok(text.includes('title="Repo &quot;One&quot;"') && text.includes('desc="repo &lt;b&gt;"'))
  assert.match(text, /lastUserMessage=2026-12-04(?! \d)/, 'last user message is a date, not a time')
  assert.doesNotMatch(text, /pending/, 'pending counts are left out')
  assert.match(text, /- ch_1 name="GitHub" enabled \(by user\) conversation=archived lastWake=2026-12-04 failing/)
  // same day, other activity: same text
  const later = buildMainWakeContext({ state, eventsById, channels: [{ ...channels[0], lastWakeAt: NOW - 60_000, pending: [] }, channels[1]], now: NOW + 3_600_000, dshWorkspaces: [{ id: 'w1', title: 'Repo "One"', lastUserMessageAt: NOW - 30_000 }, { id: 'w2', title: 'Notes', lastUserMessageAt: NOW - 86_400_000 * 3 }] })
  assert.equal(renderStandingContext(later, 60, { channelExtras: { ch_1: { enabledBy: 'user', session: 'archived' } } }), text, 'activity within the same day does not change the block')
  // workspace cap, most recent first, omission stated
  const many = { ...ctx, workspaces: Array.from({ length: 45 }, (_, i) => ({ id: `w${i}`, title: `W${i}`, type: 'general', classified: true, description: '', lastUserMessageAt: NOW - i * 86_400_000, activeCount: 0 })) }
  const capped = renderStandingContext(many, 0)
  assert.equal((capped.match(/^- w\d+ /gm) ?? []).length, 40)
  assert.match(capped, /^- w0 /m)
  assert.doesNotMatch(capped, /^- w44 /m)
  assert.match(capped, /5 less active workspaces omitted; td_workspace_list lists all/)
  // same-day activity in another workspace does not reorder the block
  const day = (a, b) => ({ ...ctx, workspaces: [{ id: 'wa', title: 'A', type: 'general', classified: true, description: '', lastUserMessageAt: a, activeCount: 0 }, { id: 'wb', title: 'B', type: 'general', classified: true, description: '', lastUserMessageAt: b, activeCount: 0 }] })
  assert.equal(renderStandingContext(day(NOW - 5000, NOW - 1000), 0), renderStandingContext(day(NOW - 1000, NOW - 5000), 0))
  assert.equal(formatLocalTime(null, 0), '-')
})

test('wake notice: feedback and involved lists, escaped', () => {
  const { state, eventsById, channels } = fixture()
  const ctx = buildMainWakeContext({ state, eventsById, channels, now: NOW, dshWorkspaces: [] })
  const text = renderWakeNotice(ctx)
  assert.match(text, /- \S+ ago skipped b0 title="old b" list=w2$/m)
  assert.match(text, /Workspace list w2 \(2\):/)
})

test('wake notice explains what clicks and dismissals can mean, only when present', () => {
  const { state, eventsById, channels } = fixture()
  const at = NOW - 1000
  const make = feedback => renderWakeNotice(buildMainWakeContext({ state, eventsById, channels, now: NOW, dshWorkspaces: [], feedback }))
  const skipOnly = make([{ at, kind: 'skipped', eventId: 'b0', title: 't', scope: 'global', workspaceId: null }])
  assert.ok(skipOnly.includes(FEEDBACK_NOTE.skipped))
  assert.ok(!skipOnly.includes(FEEDBACK_NOTE.clicked))
  const clickOnly = make([{ at, kind: 'clicked', eventId: 'b0', title: 't', scope: 'global', workspaceId: null }])
  assert.ok(clickOnly.includes(FEEDBACK_NOTE.clicked))
  assert.ok(!clickOnly.includes(FEEDBACK_NOTE.skipped))
  assert.ok(!make([]).includes(FEEDBACK_NOTE.clicked))
})

test('反馈区分标题链接、尚未发送、原样发送、修改发送和仅补发事实', () => {
  const row = { at: NOW, kind: 'clicked', eventId: 'item', title: '标题', scope: 'global' }
  const show = patch => renderWakeNotice({ now: NOW, workspaceLists: {}, dropped: {}, feedback: [{ ...row, ...patch }] })
  assert.match(show({}), /clicked item \(not sent so far\)/)
  assert.match(show({ sent: true }), /clicked item \(sent\)/)
  assert.match(show({ sent: true, sent_chars_added: 0, sent_chars_removed: 0 }), /sent unchanged/)
  assert.match(show({ sent: true, sent_chars_added: 2, sent_chars_removed: 3 }), /sent after edits \(\+2\/-3 characters\)/)
  assert.match(show({ sent: true, sentOnly: true }), /item: sent title="标题" list=global/)
  const link = show({ kind: 'link_click' })
  assert.match(link, /user clicked a title link on item/)
  assert.doesNotMatch(link, /sent|pasted/)
})

test('发送优先于打开链接，后续跳过不抹掉打开时间和原因，旧数据不补造时间', () => {
  const row = { at: NOW, kind: 'skipped', title: '项目', scope: 'global' }
  const feedback = [
    { ...row, eventId: 'skip' },
    { ...row, eventId: 'opened', linkOpenedAt: NOW - 3 * 3600000, reason: 'not-interested', downReason: 'done' },
    { ...row, eventId: 'legacy', linkClicked: true },
    { ...row, eventId: 'used', kind: 'clicked', sent: true, linkOpenedAt: NOW - 600000 },
  ]
  const text = renderWakeNotice({ now: NOW, workspaceLists: {}, dropped: {}, feedback }, { tz: 60 })
  const rows = text.split('\n').filter(line => line.startsWith('- '))
  assert.match(rows[0], /clicked used \(sent\) linkOpenedAt="2026-12-04 12:50" \(10m ago\)/)
  assert.match(rows[1], /not-interested opened linkOpenedAt="2026-12-04 10:00" \(3h ago\) reason=done/)
  assert.match(rows[2], /legacy title link opened \(time unknown\)/)
  assert.doesNotMatch(rows[2], /linkOpenedAt/)
  assert.match(rows[3], /skipped skip /)
  assert.equal(feedback[0].eventId, 'skip', '排序不修改待确认的快照')
})

test('反馈按 trigger 和 action 分组，沿用首次展示与操作的独立窗口，省略零值', () => {
  const { state, channels } = fixture()
  const start = NOW - 14 * 86400000
  const events = [
    ev('a', { trigger: 'incoming', action: 'reply', firstShownAt: start - 1, status: 'clicked', statusAt: start }),
    ev('b', { kind: 'discovery', trigger: 'incoming', action: 'fix', firstShownAt: start, status: 'skipped', statusAt: NOW }),
    ev('c', { trigger: 'deadline', action: 'fix', status: 'skipped', statusReason: 'not-interested', statusAt: NOW }),
    ev('d', { trigger: 'stale', action: 'aware', firstShownAt: start - 1 }),
  ]
  const ctx = buildMainWakeContext({ state, channels, eventsById: new Map(events.map(e => [e.id, e])), now: NOW, dshWorkspaces: [] })
  const text = renderWakeNotice(ctx)
  assert.match(text, /By trigger, last 14 days: incoming: shown 1, clicked 1, skipped 1; deadline: not-interested 1\n/)
  assert.match(text, /By action, last 14 days: reply: clicked 1; fix: shown 1, skipped 1, not-interested 1\n/)
  assert.doesNotMatch(text, /stale:|aware:/)
})

test('feedback notice: skipped and not-interested are told apart, each with one plain fact', async () => {
  const { renderWakeNotice, FEEDBACK_NOTE } = await import('../host/core/wake.js')
  const base = { now: 10_000, workspaceLists: {}, dropped: { feedback: 0 }, feedback: [
    { at: 1000, kind: 'skipped', reason: 'skip', eventId: 'ev_a', title: 'A', scope: 'global', workspaceId: null },
    { at: 2000, kind: 'skipped', reason: 'not-interested', eventId: 'ev_b', title: 'B', scope: 'global', workspaceId: null },
    { at: 3000, kind: 'skipped', eventId: 'ev_c', title: 'C (old record)', scope: 'global', workspaceId: null },
  ] }
  const text = renderWakeNotice(base)
  assert.match(text, /skipped ev_a/)
  assert.match(text, /not-interested ev_b/)
  assert.match(text, /skipped ev_c/, 'records without a reason are plain skips')
  assert.ok(text.includes(FEEDBACK_NOTE.skipped) && text.includes(FEEDBACK_NOTE.notInterested))
  assert.doesNotMatch(text, /may mean the user does not care/)
  assert.match(FEEDBACK_NOTE.notInterested, /does not yet show which aspect is unwanted .* so one does not rule out a whole direction/)
  const onlySkip = renderWakeNotice({ ...base, feedback: base.feedback.slice(0, 1) })
  assert.ok(!onlySkip.includes(FEEDBACK_NOTE.notInterested))
})

test('wake notice: per-kind numbers appear once discoveries exist, both kinds, facts only', () => {
  const { state, channels } = fixture()
  const DAY = 86_400_000
  const events = [
    ev('r1', { firstShownAt: NOW - DAY, status: 'clicked', statusAt: NOW - DAY }),
    ev('r2', { firstShownAt: NOW - DAY, status: 'skipped', statusReason: 'not-interested', statusAt: NOW - DAY }),
    ev('d1', { kind: 'discovery', channelId: null, firstShownAt: NOW - 2 * DAY, status: 'skipped', statusAt: NOW - DAY }),
    ev('d2', { kind: 'discovery', channelId: null, firstShownAt: NOW - 20 * DAY, status: 'skipped', statusAt: NOW - 19 * DAY }),
  ]
  const ctx = buildMainWakeContext({ state: { ...state, feedbackQueue: [] }, eventsById: new Map(events.map((e) => [e.id, e])), channels, now: NOW, dshWorkspaces: [] })
  assert.deepEqual(ctx.kindStats.discovery, { shown: 1, clicked: 0, skipped: 1, notInterested: 0 })
  const text = renderWakeNotice(ctx)
  assert.match(text, /By kind, last 14 days/)
  assert.match(text, /- reminder: shown 2, clicked 1, skipped 0, not-interested 1/)
  assert.match(text, /- discovery: shown 1, clicked 0, skipped 1, not-interested 0/)
})

test('wake notice: no per-kind line while there are no discoveries (reminder numbers alone are left out)', () => {
  const { state, eventsById, channels } = fixture()
  const ctx = buildMainWakeContext({ state: { ...state, feedbackQueue: [] }, eventsById, channels, now: NOW, dshWorkspaces: [] })
  assert.doesNotMatch(renderWakeNotice(ctx), /By kind/)
  assert.equal(renderWakeNotice({ now: NOW, workspaceLists: {}, dropped: { feedback: 0 }, feedback: [] }), '', 'a context without the field renders as before')
})

test('contexts: a channel-less discovery has no channel= and carries kind=discovery; reminders read as before', () => {
  const { state, channels } = fixture()
  state.lists.global = ['d1', 'r1']
  const events = [ev('d1', { kind: 'discovery', channelId: null }), ev('r1')]
  const ctx = buildMainWakeContext({ state, eventsById: new Map(events.map((e) => [e.id, e])), channels, now: NOW, dshWorkspaces: [] })
  const lines = renderStandingContext(ctx, 0).split('\n')
  const d = lines.find((l) => l.startsWith('- d1 '))
  const r = lines.find((l) => l.startsWith('- r1 '))
  assert.match(d, /kind=discovery/)
  assert.doesNotMatch(d, /channel=/)
  assert.doesNotMatch(r, /kind=/)
  assert.match(r, /channel=ch_1/)
})
