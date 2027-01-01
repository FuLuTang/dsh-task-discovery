import { test } from 'node:test'
import assert from 'node:assert/strict'
import { itemFields, itemWhitelist, channelFields, channelWhitelist, commandClass, SENT_DELAYS, DETAIL_TIMES, dayBucket } from '../host/core/telemetry-fields.js'
import { TRIGGERS, ACTIONS, URGENCIES, DOWN_REASONS, CLOSE_REASONS } from '../host/core/events.js'
import { reasons } from '../client/src/dock/feedback.js'
import { delayBucket } from '../client/src/dock/telemetry.js'

test('dock choices and timed buckets stay inside the Host wire allowlists', () => {
  assert.equal(reasons, DOWN_REASONS)
  assert.equal(reasons.includes('skip'), false)
  assert.deepEqual([0, 30_000, 120_000, 300_000].map(delayBucket), SENT_DELAYS)
  assert.deepEqual(DETAIL_TIMES, ['lt_1s', '1_3s', '3_10s', 'gte_10s'])
  assert.equal(SENT_DELAYS.includes('not_sent'), false)
  assert.equal(itemWhitelist({ sent_delay: 'not_sent' }).sent_delay, 'not_sent')
})

test('当前四个点踩原因分别统计，旧条目和已排队日包保留原来的时机分桶', () => {
  assert.deepEqual(DOWN_REASONS, ['done', 'not_important', 'irrelevant', 'incorrect'])
  for (const downReason of DOWN_REASONS) {
    assert.equal(itemFields({ downReason }, {}).downReason, downReason)
    assert.equal(itemWhitelist({ downReason }).downReason, downReason)
  }
  for (const downReason of ['outdated', 'timing', 'bad_timing']) {
    assert.equal(itemFields({ downReason }, {}).downReason, 'bad_timing')
    assert.equal(itemWhitelist({ downReason }).downReason, 'bad_timing')
  }
})

test('item mapping uses event enums, clamps counts and emits only fixed fields', () => {
  const mapped = itemFields({
    kind: 'discovery', trigger: TRIGGERS[0], action: ACTIONS[0], urgency: URGENCIES[0],
    downReason: DOWN_REASONS[0], icon: 'mail', origin: 'report', shownDays: 9,
    status: 'clicked', statusReason: 'not-interested', createdAt: 0, anchor: { externalId: 'private-id' },
    title: 'Link [site](https://example.test/x)', pushGlobal: true,
    secret: 'must-not-leak',
  }, { builtin: 'machine', tools: null }, { seenAt: 1, seenCount: 3, linkClick: true, fromLead: true, recreated: true, detail_time: '1_3s', sent: true, sent_chars_added: 13, sent_chars_removed: 2, sent_delay: 'lt_30s', scope: 'global' }, 86_400_000)
  assert.deepEqual(Object.keys(mapped), [
    'kind', 'trigger', 'action', 'urgency', 'downReason', 'icon', 'origin', 'channelKind',
    'scope', 'crossWorkspace', 'hasAnchor', 'linkType', 'seen', 'seen_count', 'link_click', 'from_lead', 'recreated',
    'detail_time', 'shownDays', 'outcome', 'sent_after_click', 'sent_delay', 'statusReason', 'ageDays', 'close_reason', 'verified_days',
    'sent_chars_added', 'sent_chars_removed',
  ])
  assert.equal(mapped.kind, 'discovery')
  assert.equal(mapped.trigger, TRIGGERS[0])
  assert.equal(mapped.action, ACTIONS[0])
  assert.equal(mapped.urgency, URGENCIES[0])
  assert.equal(mapped.downReason, DOWN_REASONS[0])
  assert.equal(mapped.scope, 'global')
  assert.equal(mapped.channelKind, 'machine')
  assert.equal(mapped.linkType, 'http')
  assert.equal(mapped.crossWorkspace, true)
  assert.equal(mapped.seen, true)
  assert.equal(mapped.seen_count, 3)
  assert.equal(mapped.link_click, true)
  assert.equal(mapped.from_lead, true)
  assert.equal(mapped.recreated, true)
  assert.equal(mapped.detail_time, '1_3s')
  assert.equal(mapped.sent_after_click, true)
  assert.equal(mapped.sent_delay, 'lt_30s')
  assert.equal(mapped.statusReason, 'not-interested')
  assert.equal(mapped.close_reason, 'unknown')
  assert.equal(mapped.sent_chars_added, 13)
  assert.equal(mapped.sent_chars_removed, 2)
  assert.equal(mapped.ageDays, '1')
  assert.equal(mapped.shownDays, '0', 'local lifetime exposure is not telemetry')
  assert.equal('title' in mapped || 'secret' in mapped, false)
})

test('item storage whitelist replaces unknown values and drops injected fields', () => {
  const safe = itemWhitelist({ kind: 'private-kind', trigger: 'secret-trigger', action: ACTIONS[0], urgency: '!!!',
    downReason: 'unknown-private-reason', origin: 'raw-origin', icon: 'private-icon', scope: 'raw-scope',
    linkType: 'file:///secret', outcome: 'raw-outcome', detail_time: 'free text', shownDays: -4,
    ageDays: 1.8, sent_after_click: 'yes', sent_delay: 'private-delay', sent_chars_added: -1, sent_chars_removed: 2.5, injected: 'do-not-copy' })
  assert.equal(safe.kind, 'unknown')
  assert.equal(safe.trigger, 'unknown')
  assert.equal(safe.action, ACTIONS[0])
  assert.equal(safe.urgency, 'unknown')
  assert.equal(safe.downReason, 'unknown')
  assert.equal(safe.icon, 'unknown')
  assert.equal(safe.scope, 'unknown')
  assert.equal(safe.linkType, 'unknown')
  assert.equal(safe.outcome, 'unknown')
  assert.equal(safe.detail_time, 'none')
  assert.equal(safe.shownDays, 'unknown')
  assert.equal(safe.sent_delay, 'not_sent')
  assert.equal(safe.ageDays, '1')
  assert.equal(safe.verified_days, 'unknown')
  assert.equal(safe.seen_count, 0)
  assert.equal(safe.link_click, false)
  assert.equal(safe.from_lead, false)
  assert.equal(safe.recreated, false)
  assert.equal(safe.sent_after_click, false)
  assert.equal(safe.sent_chars_added, 'unknown')
  assert.equal(safe.sent_chars_removed, 'unknown')
  assert.equal('injected' in safe, false)
})

test('channel mapping and persisted whitelist only return bounded aggregate fields', () => {
  const mapped = channelFields({ builtin: null, icon: 'mail', tools: [], scripts: [{ argv: ['node', 'a.mjs'] }], privateName: 'secret' }, { reports: 2.9, items: -1, failures: 4 })
  assert.deepEqual(mapped, { kind: 'custom', icon: 'mail', scope: 'none', enabled: false, enabledBy: 'unknown', hasScripts: true, shell: false, quiet_reports: 0, reports: 2, items: 0, failures: 4, toolFamilies: ['shell'] })
  assert.deepEqual(channelWhitelist({ kind: 'account alice@example.test', icon: 'user-name', scope: '/home/alice', enabled: true, enabledBy: 'user', hasScripts: true, shell: true, quiet_reports: 2, reports: 3, items: Infinity, failures: 1, toolFamilies: ['private raw', 'web'], extra: true }), {
    kind: 'unknown', icon: 'unknown', scope: 'unknown', enabled: true, enabledBy: 'user', hasScripts: true, shell: true, quiet_reports: 2, reports: 3, items: 0, failures: 1, toolFamilies: ['unknown', 'web'],
  })
})

test('commandClass recognizes a public executable or returns a coarse class', () => {
  assert.equal(commandClass('git status'), 'git')
  assert.equal(commandClass('/usr/bin/python3.12 script.py'), 'python')
  assert.equal(commandClass('GH.EXE pr view'), 'gh')
  assert.equal(commandClass('arbitrary-secret-command token'), 'other')
  assert.equal(commandClass(''), 'unknown')
  assert.equal(commandClass(null), 'unknown')
})

test('sent and detail enums use fixed buckets and unsent fallback', () => {
  assert.deepEqual(SENT_DELAYS, ['lt_30s', '30s_2m', '2_5m', 'gte_5m'])
  assert.deepEqual(DETAIL_TIMES, ['lt_1s', '1_3s', '3_10s', 'gte_10s'])
  const unsent = itemFields({}, {}, { sent: false, sent_delay: 'private' })
  assert.equal(unsent.sent_delay, 'not_sent')
  assert.equal(unsent.detail_time, 'none')
})

test('limited channel tool scope preserves gh and py families without losing them', () => {
  const row = channelFields({ builtin: null, tools: ['gh pr view', 'python3 scripts/check.py', 'gh issue list'], scripts: [{ argv: ['py', 'script.py'] }] })
  assert.equal(row.scope, 'limited')
  assert.deepEqual(row.toolFamilies, ['gh', 'py'])
})

test('outcomes map status and reason into fixed aggregate labels', () => {
  assert.equal(itemFields({ status: 'clicked' }, {}).outcome, 'clicked')
  assert.equal(itemFields({ status: 'skipped', statusReason: null }, {}).outcome, 'skipped')
  assert.equal(itemFields({ status: 'skipped', statusReason: 'not-interested' }, {}).outcome, 'not_interested')
  for (const [reason, outcome] of [['anchor-closed', 'anchor_closed'], ['closed-by-agent', 'closed_by_agent'], ['closed-by-user', 'closed_by_user'], ['workspace-removed', 'workspace_removed']]) {
    assert.equal(itemFields({ status: 'invalid', statusReason: reason }, {}).outcome, outcome)
  }
  assert.equal(itemFields({ status: 'active', firstShownAt: 0 }, {}, { seenAt: 0 }, 7 * 86_400_000).outcome, 'unknown', 'active items do not carry into outcomes')
  assert.equal(itemFields({ status: 'late_send' }, {}).outcome, 'late_send')
  assert.equal(itemFields({ status: 'unexpected' }, {}).outcome, 'unknown')
})

test('close_reason is allowed only for agent-closed events and only from CLOSE_REASONS', () => {
  const reason = CLOSE_REASONS[0]
  assert.equal(itemFields({ status: 'invalid', statusReason: 'closed-by-agent', closeReason: reason }, {}).close_reason, reason)
  assert.equal(itemFields({ status: 'invalid', statusReason: 'closed-by-agent', closeReason: 'private text' }, {}).close_reason, 'unknown')
  assert.equal(itemFields({ status: 'invalid', statusReason: 'closed-by-user', closeReason: reason }, {}).close_reason, 'unknown')
  assert.equal(itemWhitelist({ outcome: 'closed_by_agent', statusReason: 'closed-by-agent', close_reason: reason }).close_reason, reason)
  assert.equal(itemWhitelist({ outcome: 'clicked', statusReason: 'closed-by-agent', close_reason: reason }).close_reason, 'unknown')
  assert.equal(itemWhitelist({ statusReason: 'closed-by-user', close_reason: reason }).close_reason, 'unknown')
})

test('dayBucket maps finite non-negative days and rejects invalid values', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 7, 8, 100].map(dayBucket), ['0', '1', '2_3', '2_3', '4_7', '4_7', '8_plus', '8_plus'])
  assert.equal(dayBucket(-1), 'unknown')
  assert.equal(dayBucket(NaN), 'unknown')
  assert.equal(dayBucket('2'), 'unknown')
})

test('verified_days measures until statusAt or now and buckets all day fields', () => {
  const now = 10 * 86_400_000
  const active = itemFields({ status: 'active', createdAt: 0, verifiedAt: now - 3 * 86_400_000, shownDays: 2 }, {}, {}, now)
  assert.equal(active.ageDays, '8_plus')
  assert.equal(active.shownDays, '0')
  assert.equal(itemFields({ shownDays: 9 }, {}, { shownDays: 2 }).shownDays, '2_3')
  assert.equal(active.verified_days, '2_3')
  const closed = itemFields({ status: 'clicked', createdAt: 0, verifiedAt: 0, statusAt: 5 * 86_400_000 }, {}, {}, now)
  assert.equal(closed.verified_days, '4_7')
})
