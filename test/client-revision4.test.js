import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { parseInlineLinks, plainTitle, safeUrl } from '../client/src/dock/inline-links.js'

const hasLinks = title => parseInlineLinks(title).some(segment => segment.type !== 'text')
import { ENTER_MS, LEAVE_MS, nextSettleIn, reconcileSlots, settleSlots } from '../client/src/dock/stack-motion.js'
import { sentSince, submissionIds } from '../client/src/dock/visibility.js'
import { DELETE_CONSEQUENCES, channelCard, deleteOutcome } from '../client/src/admin/channel-card.js'
import { DICTIONARIES, withAppName } from '../client/src/i18n/index.js'
import en from '../client/src/i18n/en.js'
import zh from '../client/src/i18n/zh.js'

test('inline links: unsupported destinations become plain labels, empty labels stay literal', () => {
  assert.deepEqual(parseInlineLinks('Reply to [Alice](https://mail.test/1) about [PR 4](http://gh.test/pr/4).'), [
    { type: 'text', text: 'Reply to ' },
    { type: 'link', text: 'Alice', url: 'https://mail.test/1' },
    { type: 'text', text: ' about ' },
    { type: 'link', text: 'PR 4', url: 'http://gh.test/pr/4' },
    { type: 'text', text: '.' },
  ])
  assert.deepEqual(parseInlineLinks('[x](javascript:alert(1)) [y](/rel) [ ](https://a.test)'), [
    { type: 'text', text: 'x y [ ](https://a.test)' },
  ])
  assert.deepEqual(parseInlineLinks('no links'), [{ type: 'text', text: 'no links' }])
  assert.deepEqual(parseInlineLinks(null), [])
  assert.equal(plainTitle('看 [周五发布](https://a.test) 前的[清单](https://b.test)'), '看 周五发布 前的清单')
  assert.equal(hasLinks('[a](ftp://x)'), false)
  assert.equal(safeUrl('HTTPS://A.test/x'), 'https://a.test/x')
  assert.equal(safeUrl('data:text/html,1'), null)
})

test('product name lives in one key per language and is filled everywhere', () => {
  assert.equal(zh['app.name'], '任务发现&推荐')
  assert.equal(en['app.name'], 'Task Discovery & Suggestions')
  for (const [lang, dict] of Object.entries(DICTIONARIES)) {
    for (const [key, value] of Object.entries(dict)) assert.ok(!value.includes('{app}'), `${lang} ${key} still has {app}`)
  }
  assert.equal(withAppName({ 'app.name': 'N', a: '用{app}，{app}' }).a, '用N，N')
})

test('wording: Chinese UI says 推荐 (never 建议) and never spells the old name', () => {
  for (const [key, value] of Object.entries(zh)) {
    if (key === 'app.name') continue
    assert.ok(!value.includes('建议'), `${key}: ${value}`)
    assert.ok(!value.includes('任务发现'), `${key} should use {app}: ${value}`)
    assert.ok(!/子代理|子智能体|汇报|隐藏会话/.test(value), `${key}: ${value}`)
  }
  for (const [key, value] of Object.entries(en)) {
    if (key === 'app.name') continue
    assert.ok(!/task discovery/i.test(value), `${key} should use {app}: ${value}`)
    assert.ok(!/subagent/i.test(value), `${key}: ${value}`)
  }
})

test('stack motion: removed rows leave in place, new rows enter, first render does not animate', () => {
  const a = { id: 'a' }
  const b = { id: 'b' }
  const c = { id: 'c' }
  const d = { id: 'd' }
  let slots = reconcileSlots([], [a, b, c], 0, { initial: true })
  assert.deepEqual(slots.map(s => s.phase), ['stable', 'stable', 'stable'])
  slots = reconcileSlots(slots, [a, c, d], 100)
  assert.deepEqual(slots.map(s => `${s.item.id}:${s.phase}`), ['a:stable', 'b:leave', 'c:stable', 'd:enter'])
  assert.equal(nextSettleIn(slots, 100), Math.min(LEAVE_MS, ENTER_MS))
  assert.equal(settleSlots(slots, 150), slots, 'nothing changes before the duration')
  slots = settleSlots(slots, 100 + Math.max(LEAVE_MS, ENTER_MS))
  assert.deepEqual(slots.map(s => `${s.item.id}:${s.phase}`), ['a:stable', 'c:stable', 'd:stable'])
  assert.equal(nextSettleIn(slots, 999), null)
  // A leaving row that comes back re-enters; reduced motion keeps nothing around.
  const back = reconcileSlots(reconcileSlots(slots, [a, d], 0), [a, c, d], 10)
  assert.deepEqual(back.map(s => `${s.item.id}:${s.phase}`), ['a:stable', 'c:enter', 'd:stable'])
  const reduced = reconcileSlots(slots, [d], 0, { reducedMotion: true })
  assert.deepEqual(reduced.map(s => `${s.item.id}:${s.phase}`), ['d:stable'])
  assert.ok(LEAVE_MS <= 200 && ENTER_MS <= 200)
})

test('sending a message hides the bar for this visit only', () => {
  const ids = list => submissionIds({ pendingSubmissions: list.map(requestId => ({ requestId })) })
  assert.equal(submissionIds(undefined), '')
  const baseline = ids(['r1'])
  assert.equal(sentSince(baseline, ids(['r1'])), false, 'echoes already there at mount do not count')
  assert.equal(sentSince(baseline, ids([])), false, 'an echo settling away does not count')
  assert.equal(sentSince(baseline, ids(['r1', 'r2'])), true)
  assert.equal(sentSince('', ids(['r9'])), true)
  assert.equal(sentSince('', ''), false)
  const inbox = { queue: [{ source: { kind: 'user', rpcId: 'remote' } }], admitting: [{ requestId: 'r1' }], steering: [] }
  assert.equal(sentSince(baseline, submissionIds({ inbox })), false, 'moving a local echo or receiving a remote message is not a new send')
  for (const lane of ['queue', 'admitting', 'steering']) {
    assert.equal(sentSince(baseline, submissionIds({ inbox: { ...inbox, [lane]: [{ requestId: 'r2' }] } })), true, lane)
  }
})

test('channel card facts: disabled, manual mark, session state, failures, delete rights', () => {
  const card = channelCard({ id: 'ch_1', name: 'GitHub', enabled: false, enabledBy: 'user', session: { state: 'archived' }, failStreak: 2 })
  assert.deepEqual(card, { enabled: false, manual: true, canDelete: true, builtin: false, sessionState: 'archived', failing: 'streak', title: 'GitHub' })
  const builtin = channelCard({ id: 'conversation', builtin: 'conversation', enabled: true, enabledBy: 'agent', failStreak: 1 })
  assert.equal(builtin.canDelete, false)
  assert.equal(builtin.manual, false)
  assert.equal(builtin.failing, 'once')
  assert.equal(builtin.sessionState, 'unknown')
  assert.equal(channelCard({ id: 'x', session: { state: 'weird' } }).sessionState, 'unknown')
  assert.equal(channelCard({ id: 'x', title: '渠道 · 邮件' }).title, '渠道 · 邮件')
})

test('delete confirmation lists three consequences and the outcome is reported honestly', () => {
  assert.equal(DELETE_CONSEQUENCES.length, 3)
  for (const key of DELETE_CONSEQUENCES) assert.ok(en[key] && zh[key], key)
  assert.ok(/不可撤销/.test(zh['ch.deleteConfirm.final']))
  assert.equal(deleteOutcome({ ok: true, archived: true, filesRemoved: true }), null)
  assert.equal(deleteOutcome({ ok: true, archived: false, filesRemoved: true }), 'notArchived')
  assert.equal(deleteOutcome({ ok: true, archived: true, filesRemoved: false }), 'filesKept')
  assert.equal(deleteOutcome({ ok: true, archived: false, filesRemoved: false }), 'bothKept')
  for (const k of ['notArchived', 'filesKept', 'bothKept']) assert.ok(en[`ch.deleteOutcome.${k}`] && zh[`ch.deleteOutcome.${k}`])
  for (const k of ['ch.disabledTag', 'ch.manual', 'ch.manualHint', 'ch.session.archived', 'ch.session.missing', 'ch.session.none', 'banner.frozen.title']) assert.ok(en[k] && zh[k], k)
})

test('width rule of the new-conversation list (CSS): longest entry wide, centred, capped by the composer', async () => {
  const css = await readFile(new URL('../client/src/styles/dock.css', import.meta.url), 'utf8')
  const rule = sel => css.match(new RegExp(`${sel.replace('.', '\\.')} \\{([^}]*)\\}`))?.[1] ?? ''
  assert.match(rule('.tdx-stack-frame'), /justify-content:\s*center/)
  assert.match(rule('.tdx-stack'), /width:\s*fit-content/)
  assert.match(rule('.tdx-stack'), /max-width:\s*100%/)
  assert.match(rule('.tdx-dock'), /max-width:\s*var\(--dsh-composer-card-max-width/)
  assert.doesNotMatch(css, /--tdx-dock-trim|--dsh-composer-dock-inset/)
  const { DOCK_ORDER } = await import('../client/src/constants.js')
  assert.ok(DOCK_ORDER > 20, 'suggestions follow the built-in queue and timeline')
  assert.match(css, /prefers-reduced-motion[\s\S]*tdx-stack-slot/)
})

import { activateSessionLink, sessionLinkId } from '../client/src/dock/inline-links.js'
import { hoverStep } from '../client/src/dock/row-layout.js'

test('conversation links: dsh://session/<id> with a safe id, mixed with web links', () => {
  const id = 'session-fceeedcd-1a2b_3C'
  assert.deepEqual(parseInlineLinks(`接着 [上次的讨论](dsh://session/${id}) 看 [PR](https://gh.test/1)`), [
    { type: 'text', text: '接着 ' },
    { type: 'session', text: '上次的讨论', sessionId: id },
    { type: 'text', text: ' 看 ' },
    { type: 'link', text: 'PR', url: 'https://gh.test/1' },
  ])
  assert.equal(sessionLinkId(`dsh://session/${id}`), id)
  assert.equal(plainTitle(`[上次的讨论](dsh://session/${id})`), '上次的讨论')
  assert.equal(hasLinks(`[a](dsh://session/${id})`), true)
})

test('local file paths disappear from both displayed titles and accessible names', () => {
  const title = '12 月 23 日核对：[每日预算 150 次](</home/user/my docs (old)/README.md#L42-L46>)不限制整轮评测'
  const text = '12 月 23 日核对：每日预算 150 次不限制整轮评测'
  assert.deepEqual(parseInlineLinks(title), [{ type: 'text', text }])
  assert.equal(plainTitle(title), text)
  assert.equal(plainTitle('[文件](/tmp/test.md)与[网页](https://a.test)'), '文件与网页')
})

test('conversation links with bad ids or other dsh paths retain just the label', () => {
  for (const target of [
    'dsh://session/bad id', 'dsh://session/a.b', 'dsh://session/../x', 'dsh://session/', `dsh://session/${'a'.repeat(129)}`,
    'dsh://turn/session-1', 'dsh://session/x/turn/3', 'dsh:session/x', 'dshx://session/x',
  ]) {
    const title = `[t](${target})`
    assert.deepEqual(parseInlineLinks(title), [{ type: 'text', text: 't' }], target)
  }
  assert.equal(sessionLinkId(`dsh://session/${'a'.repeat(128)}`), 'a'.repeat(128))
})

test('clicking a conversation link calls openSession; failures are reported, never a web navigation', async () => {
  const opened = []
  let failed = 0
  assert.equal(await activateSessionLink('session-1', async (id) => { opened.push(id); return true }, () => { failed += 1 }), true)
  assert.deepEqual(opened, ['session-1'])
  assert.equal(failed, 0)
  assert.equal(await activateSessionLink('session-2', async () => false, () => { failed += 1 }), false)
  assert.equal(await activateSessionLink('session-3', () => { throw new Error('unknown session') }, () => { failed += 1 }), false)
  assert.equal(await activateSessionLink('session-4', undefined, () => { failed += 1 }), false)
  assert.equal(failed, 3)
  for (const k of ['tip.session', 'dock.openSession', 'dock.openSessionFailed']) assert.ok(en[k] && zh[k], k)
})

import { openSessionResult as openResult } from '../client/src/session-open.js'

test('openSession confirms the id in the client session list before navigating', async () => {
  const list = { ids: ['a'], byId: { a: {} } }
  const sessions = { list: { getSnapshot: () => list }, refresh: async () => { list.ids.push('b') } }
  const opened = []
  const workspace = { openSession: (t) => { opened.push(t) } }
  const openSessionChecked = async (id, deps) => (await openResult(id, deps)).ok
  assert.equal(await openSessionChecked('a', { sessions, workspace }), true)
  // Unknown at first, known after one refresh (e.g. just created).
  assert.equal(await openSessionChecked('b', { sessions, workspace }), true)
  // Still unknown after the refresh: no navigation, reported as failure.
  assert.equal(await openSessionChecked('zzz', { sessions, workspace }), false)
  assert.deepEqual(opened, ['a', 'b'])
  // A refresh that hangs is bounded in time.
  const slow = { list: { getSnapshot: () => ({ ids: [] }) }, refresh: () => new Promise(() => {}) }
  assert.equal(await openSessionChecked('x', { sessions: slow, workspace, timeoutMs: 20 }), false)
  // Navigation that throws is a failure; no workspace service is a failure.
  assert.equal(await openSessionChecked('a', { sessions, workspace: { openSession() { throw new Error('boom') } }, warn() {} }), false)
  assert.equal(await openSessionChecked('a', { sessions }), false)
})

import { pointerTarget, samePointerTarget } from '../client/src/dock/row-layout.js'

// Minimal element stand-in: closest() over a list of selectors this element "matches".
function fakeEl(matches, chipIndex) {
  const chip = chipIndex === null ? null : { getAttribute: () => String(chipIndex) }
  return {
    closest(selector) {
      if (selector === '[data-chip-index]') return chip
      return matches.some(m => selector.includes(m)) ? {} : null
    },
  }
}

test('inline links count as buttons for chip expansion (no expansion from a link)', () => {
  assert.deepEqual(pointerTarget(fakeEl(['.tdx-inline-link'], 1)), { index: 1, part: 'link' })
  assert.deepEqual(pointerTarget(fakeEl(['.tdx-item-action'], 2)), { index: 2, part: 'action' })
  assert.deepEqual(pointerTarget(fakeEl([], 0)), { index: 0, part: 'body' })
  assert.deepEqual(pointerTarget(fakeEl([], null)), { index: null, part: 'none' })
  assert.deepEqual(pointerTarget(null), { index: null, part: 'none' })
  // hoverStep treats anything but the body as a button: a link blocks expansion like ×.
  const t = pointerTarget(fakeEl(['.tdx-inline-link'], 1))
  const step = hoverStep(null, { index: t.index, onAction: t.part !== 'body', shownIndex: -1 })
  assert.equal(step.decision, 'none')
})

test('an expansion is dropped when the pointer no longer rests on the same part of the same chip', () => {
  assert.equal(samePointerTarget({ index: 1, part: 'body' }, { index: 1, part: 'body' }), true)
  assert.equal(samePointerTarget({ index: 1, part: 'body' }, { index: 1, part: 'link' }), false)
  assert.equal(samePointerTarget({ index: 1, part: 'link' }, { index: 1, part: 'body' }), false, 'a link that moved away turns into the fill button')
  assert.equal(samePointerTarget({ index: 1, part: 'body' }, { index: 2, part: 'body' }), false)
  assert.equal(samePointerTarget(null, { index: 1, part: 'body' }), false)
})

import { RECHECK_MOVE_PX, expansionRecheck } from '../client/src/dock/row-layout.js'
import { openSessionResult, sessionAvailability } from '../client/src/session-open.js'
import { createPendingSet, moreBelow, promptOverflows } from '../client/src/dock/inline-links.js'
import { shouldRefocusAfterDelete } from '../client/src/admin/channel-card.js'

test('expansion re-check: uses the point of expansion; moving on more than 3px skips the delayed check', () => {
  const at = { x: 100, y: 20 }
  assert.equal(expansionRecheck(at, { x: 100, y: 20 }), 'verify')
  assert.equal(expansionRecheck(at, { x: 102, y: 22 }), 'verify', '≈2.8px is still resting')
  assert.equal(expansionRecheck(at, { x: 100 + RECHECK_MOVE_PX + 1, y: 20 }), 'skip', 'moving towards a link or × is normal use')
  assert.equal(expansionRecheck(at, null), 'skip')
  assert.equal(expansionRecheck(null, at), 'skip')
})

test('session availability follows the host rule: ids for membership, archived first', () => {
  const sessions = { list: { getSnapshot: () => ({ ids: ['a'], byId: { a: {}, ghost: {} } }) } }
  const workspaces = { list: { getSnapshot: () => ({ archivedSessionIds: ['old'] }) } }
  assert.equal(sessionAvailability(sessions, workspaces, 'a'), 'available')
  assert.equal(sessionAvailability(sessions, workspaces, 'ghost'), 'unavailable', 'byId fallback rows do not count')
  assert.equal(sessionAvailability(sessions, workspaces, 'old'), 'archived')
  assert.equal(sessionAvailability(undefined, undefined, 'a'), 'unavailable')
})

test('opening reports archived, and drops the navigation when the user moved on during the refresh', async () => {
  const ids = []
  const sessions = { list: { getSnapshot: () => ({ ids }) }, refresh: async () => { ids.push('late') } }
  const workspaces = { list: { getSnapshot: () => ({ archivedSessionIds: ['old'] }) } }
  const opened = []
  const workspace = { openSession: (t) => { opened.push(t) } }
  assert.deepEqual(await openSessionResult('old', { sessions, workspaces, workspace }), { ok: false, reason: 'archived' })
  assert.deepEqual(await openSessionResult('late', { sessions, workspaces, workspace, stillWanted: () => false }), { ok: false, reason: 'cancelled' })
  assert.deepEqual(opened, [])
  assert.deepEqual(await openSessionResult('late', { sessions, workspaces, workspace, stillWanted: () => true }), { ok: true })
  assert.deepEqual(opened, ['late'])
  // A cancelled open is silent; other failures are reported with their reason.
  const reasons = []
  assert.equal(await activateSessionLink('x', async () => ({ ok: false, reason: 'cancelled' }), r => reasons.push(r)), false)
  assert.equal(await activateSessionLink('x', async () => ({ ok: false, reason: 'archived' }), r => reasons.push(r)), false)
  assert.deepEqual(reasons, ['archived'])
  for (const k of ['dock.openingSession', 'dock.openSessionArchived']) assert.ok(en[k] && zh[k], k)
})

test('a conversation link being opened ignores repeated clicks', () => {
  const pending = createPendingSet()
  assert.equal(pending.start('e1:1'), true)
  assert.equal(pending.start('e1:1'), false)
  assert.equal(pending.start('e1:3'), true)
  pending.finish('e1:1')
  assert.equal(pending.start('e1:1'), true)
})

test('prompt overflow is measured from the box (re-run by ResizeObserver)', () => {
  assert.equal(promptOverflows({ scrollHeight: 300, clientHeight: 120 }), true)
  assert.equal(promptOverflows({ scrollHeight: 121, clientHeight: 120 }), false)
  assert.equal(promptOverflows(null), false)
})

test('focus moves after a delete only when it would be lost', () => {
  const body = { tagName: 'BODY' }
  const doc = { body }
  body.ownerDocument = doc
  const inside = { tagName: 'BUTTON', ownerDocument: doc }
  const elsewhere = { tagName: 'INPUT', ownerDocument: doc }
  const card = { contains: el => el === inside }
  assert.equal(shouldRefocusAfterDelete(body, card), true)
  assert.equal(shouldRefocusAfterDelete(null, card), true)
  assert.equal(shouldRefocusAfterDelete(inside, card), true)
  assert.equal(shouldRefocusAfterDelete(elsewhere, card), false)
})

import { placeCard, placeCardAtPointer, placeFloatingCard } from '../client/src/ui/position.js'

test('hover card beside the pointer: right of it, below the hovered row; flips and clamps', () => {
  const viewport = { width: 1200, height: 800 }
  const card = { width: 360, height: 232 }
  const row = { left: 100, top: 300, right: 700, bottom: 340 }
  // Right of the pointer, top 4px under the row: never covers the row or its ×.
  assert.deepEqual(placeCardAtPointer({ point: { x: 300, y: 320 }, anchor: row, card, viewport }),
    { left: 312, top: 344, maxHeight: 448, placement: 'right', vertical: 'below' })
  // No room on the right: flipped to the pointer's left.
  const flipped = placeCardAtPointer({ point: { x: 1000, y: 320 }, anchor: row, card, viewport })
  assert.equal(flipped.placement, 'left')
  assert.equal(flipped.left, 1000 - 12 - 360)
  // No room below the row: above its top edge.
  const low = { left: 100, top: 640, right: 700, bottom: 680 }
  const above = placeCardAtPointer({ point: { x: 300, y: 660 }, anchor: low, card, viewport })
  assert.equal(above.vertical, 'above')
  assert.equal(above.top, 640 - 4 - 232)
  assert.ok(above.top + 232 <= low.top, 'above the row, not over it')
  // Room on neither side: the larger side, capped by maxHeight, inside the viewport.
  const tall = placeCardAtPointer({ point: { x: 300, y: 320 }, anchor: row, card: { width: 360, height: 2000 }, viewport })
  assert.equal(tall.vertical, 'below')
  assert.equal(tall.maxHeight, 800 - 8 - 344)
  assert.ok(tall.top >= 8)
  // Too narrow for either side: clamped horizontally.
  const narrow = placeCardAtPointer({ point: { x: 200, y: 320 }, anchor: row, card, viewport: { width: 400, height: 800 } })
  assert.ok(narrow.left >= 8 && narrow.left + 360 <= 392)
  // No pointer (keyboard focus, long press): the anchor placement as before.
  const anchor = { left: 100, top: 600, right: 500, bottom: 640 }
  const viaAnchor = placeFloatingCard({ point: null, anchor, card, viewport })
  assert.deepEqual({ ...viaAnchor, maxHeight: 0 }, { ...placeCard({ anchor, card, viewport }), maxHeight: 0 })
  assert.equal(viaAnchor.maxHeight, 232, 'but never taller than the card cap')
})

import { bridgeTriangle, inSafeTriangle, nearEdge } from '../client/src/ui/position.js'

test('hover bridge: the path from the row down-right to the card is inside the safe triangle; the row\'s × is not', () => {
  const row = { left: 100, top: 300, right: 700, bottom: 340 }
  const card = { left: 312, top: 344, right: 672, bottom: 576 }
  const [a, b] = nearEdge(card, row)
  assert.deepEqual([a, b], [{ x: 312, y: 344 }, { x: 672, y: 344 }])
  const apex = { x: 300, y: 340 } // where the pointer left the row (its bottom edge)
  assert.equal(inSafeTriangle({ x: 306, y: 342 }, apex, a, b), true, 'diagonal towards the card')
  assert.equal(inSafeTriangle({ x: 400, y: 343 }, apex, a, b), true)
  assert.equal(inSafeTriangle({ x: 290, y: 343 }, apex, a, b), false, 'down-left, away from the card')
  // The row's × is above the leave point: outside the triangle, so the normal grace applies.
  assert.equal(inSafeTriangle({ x: 690, y: 320 }, apex, a, b), false)
  // Widened to the leave point: crossing the 4px gap straight down or diagonally keeps the card.
  const [apex2, a2, b2] = bridgeTriangle(apex, card, row)
  assert.equal(inSafeTriangle({ x: 301, y: 342 }, apex2, a2, b2), true, 'diagonal at 45° through the gap')
  assert.equal(inSafeTriangle({ x: 300, y: 343 }, apex2, a2, b2), true, 'straight down through the gap')
  assert.equal(inSafeTriangle({ x: 300, y: 330 }, apex2, a2, b2), false, 'back up into the row (towards its ×)')
  // Flipped to the pointer's left: crossing the 4px gap straight down or diagonally left is covered too.
  const leftCard = { left: 20, top: 344, right: 288, bottom: 576 }
  const [apexL, aL, bL] = bridgeTriangle(apex, leftCard, row)
  assert.equal(inSafeTriangle({ x: 299, y: 342 }, apexL, aL, bL), true, 'diagonal left through the gap')
  assert.equal(inSafeTriangle({ x: 300, y: 343 }, apexL, aL, bL), true, 'straight down through the gap when flipped left')
  // A card above the row uses its bottom edge.
  const up = { left: 312, top: 60, right: 672, bottom: 296 }
  assert.deepEqual(nearEdge(up, row)[0], { x: 312, y: 296 })
})

import { leftEdges as leftEdges4, rowAlignment, rowWidth } from '../client/src/dock/row-layout.js'
import { measuredStrip } from './dock-layout-fixture.js'

test('single row: centred only when everything fits; shrunk rows stay left-aligned', async () => {
  const { plan: fits } = measuredStrip({ available: 800, gap: 6, naturals: [120, 150], minWidth: 100 })
  assert.equal(rowAlignment(fits), 'center')
  const { plan: shrunk } = measuredStrip({ available: 310, gap: 6, naturals: [200, 220], minWidth: 100 })
  assert.equal(shrunk.fits, false)
  assert.equal(rowAlignment(shrunk), 'start')
  const folded = measuredStrip({ available: 290, gap: 6, naturals: [200, 220], minWidth: 100 })
  assert.equal(folded.plan.hidden, 1)
  assert.equal(folded.offset, 17, 'the visible prefix and +N are centred together')
  assert.equal(rowAlignment(null), 'start', 'before measuring')
  const css = await readFile(new URL('../client/src/styles/dock.css', import.meta.url), 'utf8')
  assert.match(css, /\.tdx-row\[data-align='center'\]\s*\{[^}]*justify-content:\s*center/)
})

test('centred rows use right slack only and pointer expansion stays on the visible entry (randomized)', () => {
  let seed = 7
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
  let checked = 0
  for (let round = 0; round < 800; round += 1) {
    const count = 2 + Math.floor(rand() * 2)
    const naturals = Array.from({ length: count }, () => 100 + Math.floor(rand() * 400))
    const available = 250 + Math.floor(rand() * 900)
    const input = { available, gap: 6, naturals, minWidth: 100 }
    const { plan, layout, offset, toggle } = measuredStrip(input)
    for (let i = 0; i < plan.widths.length; i += 1) {
      const expanded = layout(i).widths
      const base = plan.widths
      assert.ok(rowWidth(expanded, 6, toggle) + offset <= available)
      if (plan.fits) assert.equal(leftEdges4(expanded, 6)[i], leftEdges4(base, 6)[i])
      const left = leftEdges4(base, 6)[i]
      const x = left + Math.floor(rand() * Math.max(1, base[i] - 30))
      const accepted = layout(i, x)?.widths
      if (accepted) {
        const l2 = leftEdges4(accepted, 6)[i]
        assert.ok(x >= l2 && x < l2 + accepted[i] - 30, 'pointer still on the same entry body after expanding')
        checked += 1
      }
    }
  }
  assert.ok(checked > 50)
})

import { itemsShifted, lockedRowOffset } from '../client/src/dock/row-layout.js'

test('centred row: offset locked while the pointer is inside; a live update arms the click guard', () => {
  assert.equal(lockedRowOffset({ locked: null, contentWidth: 300, available: 800 }), null, 'not locked: CSS centring')
  assert.equal(lockedRowOffset({ locked: 250, contentWidth: 300, available: 800 }), 250, 'same offset after an update')
  assert.equal(lockedRowOffset({ locked: 250, contentWidth: 700, available: 800 }), 100, 'never pushes content past the right edge')
  assert.equal(lockedRowOffset({ locked: 250, contentWidth: 900, available: 800 }), 0)
  assert.equal(itemsShifted(null, ['a']), false, 'first render')
  assert.equal(itemsShifted(['a', 'b'], ['a', 'b']), false)
  assert.equal(itemsShifted(['a', 'b'], ['c', 'a', 'b']), true, 'a new suggestion arrived')
  assert.equal(itemsShifted(['a', 'b'], ['b', 'a']), true)
})

import { PREVIEW_VISIBLE, initialRotation, rotateAfterDismiss, rotationItems, samplePool } from '../client/src/dock/preview.js'

test('preview pool covers the edge cases; the conversation-link sample needs a session to point at', () => {
  const tt = (k, p) => (en[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => p?.[n] ?? `{${n}}`)
  const pool = samplePool(tt, 0, { sessionLinkId: 'session-abc' })
  assert.ok(hasLinks(pool[0].title) && parseInlineLinks(pool[0].title).filter(s => s.type === 'link').length >= 2, 'several web links')
  assert.ok(/\p{Extended_Pictographic}/u.test(pool[0].icon), 'emoji icon')
  assert.ok(pool.some(i => i.icon === 'git-pull-request'), 'Lucide icon')
  assert.ok(pool.some(i => i.icon === ''), 'no icon → default')
  assert.ok(pool.some(i => i.title.length > 60), 'long title (truncation)')
  const conv = pool.find(i => parseInlineLinks(i.title).some(s => s.type === 'session'))
  assert.equal(parseInlineLinks(conv.title).find(s => s.type === 'session').sessionId, 'session-abc')
  const credit = pool.find(i => i.id === 'preview:5').prompt
  assert.match(credit, /photo credit/i)
  assert.doesNotMatch(credit, /[\r\n]/)
  assert.ok(credit.length < 120 && pool.some(i => i.prompt.length > 300), 'a short photo credit request and a long prompt')
  assert.ok(pool.every(i => i.sample === true))
  assert.equal(samplePool(tt, 0, {}).some(i => i.id === 'preview:4'), false, 'no session to point at: left out')
  for (const n of [1, 2, 3, 4, 5, 6]) for (const f of ['title', 'prompt', 'channel']) assert.ok(en[`preview.item${n}.${f}`] && zh[`preview.item${n}.${f}`], `preview.item${n}.${f}`)
})

test('removal demo: 3 shown, × brings in the next from the reserve and cycles forever', () => {
  const size = 6
  let state = initialRotation(size)
  assert.deepEqual(state.shown.map(e => e.index), [0, 1, 2])
  assert.equal(PREVIEW_VISIBLE, 3)
  const seen = []
  for (let step = 0; step < 20; step += 1) {
    const victim = state.shown[step % state.shown.length]
    state = rotateAfterDismiss(state, victim.key, size)
    assert.equal(state.shown.length, 3, 'always three')
    assert.equal(new Set(state.shown.map(e => e.index)).size, 3, 'no duplicate on screen')
    assert.equal(new Set(state.shown.map(e => e.key)).size, 3)
    seen.push(state.shown[2].index)
  }
  assert.deepEqual(seen.slice(0, 3), [3, 4, 5], 'reserve in order')
  assert.ok(seen.slice(3).includes(0), 'then back to the start of the pool')
  // Keys differ per turn, so a returning sample is a new row (animates in).
  const keys = []
  let s2 = initialRotation(4)
  for (let i = 0; i < 6; i += 1) { s2 = rotateAfterDismiss(s2, s2.shown[0].key, 4); keys.push(s2.shown[2].key) }
  assert.equal(new Set(keys).size, keys.length)
  const pool = samplePool(k => k, 0, {})
  assert.equal(new Set(rotationItems(pool, state).map(i => i.id)).size, 3)
  assert.equal(rotateAfterDismiss(state, 'nope', size), state, 'unknown key: no change')
})

test('pointer card never covers the composer: limited above it, flipped above the row when short of room', () => {
  const viewport = { width: 1200, height: 800 }
  const card = { width: 360, height: 232 }
  const row = { left: 100, top: 300, right: 700, bottom: 340 }
  // Composer at 500: below the row there is 500 - 4 - 344 = 152px → too little for 232, room above (288) → above.
  const above = placeCardAtPointer({ point: { x: 300, y: 320 }, anchor: row, card, viewport, floor: 500 })
  assert.equal(above.vertical, 'above')
  assert.ok(above.top + 232 <= row.top)
  // Composer far below: below the row as usual, and never past the composer.
  const below = placeCardAtPointer({ point: { x: 300, y: 320 }, anchor: row, card, viewport, floor: 700 })
  assert.equal(below.vertical, 'below')
  assert.ok(below.top + Math.min(232, below.maxHeight) <= 700 - 4)
  // Neither side fits: the larger side, height capped so it still stops above the composer.
  const tight = placeCardAtPointer({ point: { x: 300, y: 320 }, anchor: { ...row, top: 100, bottom: 140 }, card: { width: 360, height: 600 }, viewport, floor: 560 })
  assert.equal(tight.vertical, 'below')
  assert.ok(tight.top + tight.maxHeight <= 560 - 4)
})

test('item scope: shown on the card, global ones look lighter', async () => {
  for (const k of ['card.scope.workspace', 'card.scope.global']) assert.ok(en[k] && zh[k], k)
  assert.equal(zh['card.scope.workspace'], '当前工作区')
  assert.equal(en['card.scope.global'], 'Global')
  const css = await readFile(new URL('../client/src/styles/dock.css', import.meta.url), 'utf8')
  assert.match(css, /\.tdx-chip\[data-scope='global'\],\s*\.tdx-chip\[data-scope='other'\]\s*\{[^}]*50%/, 'items pushed from another workspace look as light as global ones (CONTRACT §19)')
  assert.match(css, /\.tdx-stack-item\[data-scope='global'\]:hover/)
  assert.match(css, /\.tdx-stack-item\[data-scope='other'\]:hover/)
  const pool = samplePool(k => k, 0, {})
  assert.equal(pool.filter(i => i.scope === 'workspace').length, 1, 'one workspace sample to compare')
})

import { fixListWidth, rowTransitions } from '../client/src/dock/stack-motion.js'
import { pointerStillOver } from '../client/src/ui/position.js'

test('vertical list width: fixed at the first non-empty render, then unchanged for the mount', () => {
  assert.equal(fixListWidth(null, { measured: 0, hasItems: false }), null, 'nothing shown yet: no width')
  assert.equal(fixListWidth(null, { measured: 0, hasItems: true }), null, 'not laid out yet')
  const w = fixListWidth(null, { measured: 412.3, hasItems: true })
  assert.equal(w, 413, 'first entries: their natural width')
  assert.equal(fixListWidth(w, { measured: 250, hasItems: true }), 413, 'the long one removed: unchanged')
  assert.equal(fixListWidth(w, { measured: 700, hasItems: true }), 413, 'a longer one arrives: unchanged (ellipsis)')
  assert.equal(fixListWidth(w, { measured: 0, hasItems: false }), 413, 'emptied for a moment: unchanged')
  assert.equal(fixListWidth(null, { measured: 300, hasItems: true }), 300, 'a remount measures again')
})

test('vertical list width: only a narrower window shrinks it (CSS cap), no transition left', async () => {
  const css = await readFile(new URL('../client/src/styles/dock.css', import.meta.url), 'utf8')
  const rule = css.match(/\.tdx-stack \{([^}]*)\}/)?.[1] ?? ''
  assert.match(rule, /max-width:\s*100%/)
  assert.doesNotMatch(rule, /transition|interpolate-size/)
})

test('a live update with the same items keeps every row (and its open card) in place', () => {
  const v1 = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }]
  const v2 = [{ id: 'a', title: 'A', verifiedAt: 2 }, { id: 'b', title: 'B', verifiedAt: 2 }]
  const slots = reconcileSlots(reconcileSlots([], v1, 0, { initial: true }), v2, 10)
  assert.deepEqual(slots.map(s => `${s.item.id}:${s.phase}`), ['a:stable', 'b:stable'], 'no leave/enter: nothing remounts or closes')
  assert.equal(slots[0].item.verifiedAt, 2, 'fresh data shown')
})

test('mouse not moved: a reported leave does not close the card', () => {
  const anchor = { contains: el => el === 'row' }
  const card = { contains: el => el === 'card' }
  const doc = at => ({ elementFromPoint: () => at })
  assert.equal(pointerStillOver({ x: 1, y: 1 }, anchor, card, doc('row')), true)
  assert.equal(pointerStillOver({ x: 1, y: 1 }, anchor, card, doc('card')), true)
  assert.equal(pointerStillOver({ x: 1, y: 1 }, anchor, card, doc('elsewhere')), false)
  assert.equal(pointerStillOver(null, anchor, card, doc('row')), false)
})

test('single row motion: who leaves, enters and stays', () => {
  assert.deepEqual(rowTransitions(null, ['a', 'b']), { leaving: [], entering: [], staying: ['a', 'b'] }, 'first render: nothing animates')
  assert.deepEqual(rowTransitions(['a', 'b', 'c'], ['a', 'c', 'd']), { leaving: ['b'], entering: ['d'], staying: ['a', 'c'] })
  assert.deepEqual(rowTransitions(['a'], ['a']), { leaving: [], entering: [], staying: ['a'] })
})

test('removal + refill keeps the vertical list height steady (same duration and easing)', async () => {
  const css = await readFile(new URL('../client/src/styles/dock.css', import.meta.url), 'utf8')
  // The leaving row collapses with a 180ms transition, the entering row grows with a 180ms
  // animation of the same easing: at every moment their fractions add up to one row.
  assert.match(css, /\.tdx-stack-slot\s*\{[^}]*transition:\s*grid-template-rows var\(--tdx-row-duration, 180ms\) ease/)
  assert.match(css, /\.tdx-stack-slot\[data-phase='enter'\]\s*\{\s*animation:\s*tdx-slot-grow var\(--tdx-row-duration, 180ms\) ease;/)
  assert.match(css, /@keyframes tdx-slot-grow\s*\{\s*from\s*\{\s*grid-template-rows:\s*0fr;/)
  const ease = p => p // same curve for both, so any curve cancels out; linear stands in here
  for (const p of [0, 0.25, 0.5, 0.75, 1]) assert.equal((1 - ease(p)) + ease(p), 1)
  // And in state terms: one removal + one refill keeps three slots' worth of height.
  let state = initialRotation(6)
  state = rotateAfterDismiss(state, state.shown[0].key, 6)
  assert.equal(state.shown.length, 3)
})

import { takeoverCountOf } from '../client/src/admin/channel-card.js'

test('"existing conversations keep being used" counts channel conversations, not channels', () => {
  assert.equal(takeoverCountOf([{ id: 'conversation', session: { state: 'none' } }]), 0, 'built-in channel without a conversation: no sentence')
  assert.equal(takeoverCountOf([{ session: { state: 'ok' } }, { session: { state: 'archived' } }, { session: { state: 'missing' } }, {}]), 2)
  assert.equal(takeoverCountOf(null), 0)
})

test('plain wording: no internal jargon in user-facing Chinese copy', () => {
  for (const [key, value] of Object.entries(zh)) {
    if (key.startsWith('preview.item')) continue
    assert.ok(!/墓碑|锚点|无人值守|审批|冻结|运行强度|回传/.test(value), `${key}: ${value}`)
  }
  assert.ok(zh['settings.firstUse.step1'].startsWith('第一步') && zh['settings.firstUse.step2'].startsWith('第二步'))
  assert.equal(zh['tomb.title'], '已处理的推荐')
  // The user's term is 渠道, explained once in plain words where it first appears.
  assert.equal(zh['ch.title'], '渠道')
  assert.ok(zh['ch.desc'].startsWith('渠道 = 插件盯着的一个信息来源'))
  assert.ok(zh['settings.after.create'].includes('渠道 = 插件盯着的一个信息来源'))
  assert.ok(en['ch.desc'].startsWith('A channel is one place the plugin watches'))
  for (const [key, value] of Object.entries(zh)) {
    if (key === 'reason.anchor-closed' || key.startsWith('preview.item')) continue
    assert.ok(!/来源对话|检查来源/.test(value), `${key}: use 渠道: ${value}`)
  }
})

test('change log: the "schedule" turn source (a DSH reminder woke the main conversation) has copy', () => {
  assert.equal(zh['turn.schedule'], '处理到期提醒时')
  assert.equal(en['turn.schedule'], 'while handling a reminder')
})

import { CARD_MAX_HEIGHT } from '../client/src/ui/position.js'

test('detail card height is capped wherever it opens (the inline max-height used to replace the 232px cap)', async () => {
  const viewport = { width: 1200, height: 900 }
  const tall = { width: 360, height: 640 } // a 15-line prompt
  const row = { left: 100, top: 780, right: 700, bottom: 808 } // existing conversation: lots of room above
  const keyboard = placeFloatingCard({ point: null, anchor: row, card: tall, viewport })
  assert.equal(keyboard.maxHeight, CARD_MAX_HEIGHT)
  assert.equal(keyboard.placement, 'above')
  assert.equal(keyboard.top, row.top - 8 - CARD_MAX_HEIGHT, 'placed for the capped height, right above the row')
  const pointer = placeFloatingCard({ point: { x: 300, y: 790 }, anchor: row, card: tall, viewport, floor: null })
  assert.equal(pointer.maxHeight, CARD_MAX_HEIGHT)
  const narrow = placeFloatingCard({ point: null, anchor: { left: 8, top: 600, right: 360, bottom: 628 }, card: tall, viewport: { width: 375, height: 700 } })
  assert.equal(narrow.maxHeight, CARD_MAX_HEIGHT, 'narrow window')
  const cramped = placeFloatingCard({ point: { x: 300, y: 140 }, anchor: { left: 100, top: 120, right: 700, bottom: 150 }, card: tall, viewport, floor: 260 })
  assert.ok(cramped.maxHeight < CARD_MAX_HEIGHT, 'less room than the cap: the room wins')
  const short = placeFloatingCard({ point: null, anchor: row, card: { width: 360, height: 120 }, viewport })
  assert.equal(short.top, row.top - 8 - 120, 'a short card keeps its own height')
  const css = await readFile(new URL('../client/src/styles/dock.css', import.meta.url), 'utf8')
  assert.match(css, new RegExp(`\\.tdx-card \\{[^}]*max-height: ${CARD_MAX_HEIGHT}px;`), 'stylesheet and constant agree')
})

test('prompt fade: only while there is more below; scrolled to the end it goes; quiet scrollbar without arrows', async () => {
  assert.equal(moreBelow({ scrollHeight: 300, clientHeight: 120, scrollTop: 0 }), true)
  assert.equal(moreBelow({ scrollHeight: 300, clientHeight: 120, scrollTop: 180 }), false)
  assert.equal(moreBelow({ scrollHeight: 120, clientHeight: 120, scrollTop: 0 }), false)
  const css = await readFile(new URL('../client/src/styles/dock.css', import.meta.url), 'utf8')
  assert.match(css, /\.tdx-card-prompt\[data-more='true'\] \{[^}]*mask-image/)
  assert.match(css, /\.tdx-card-prompt::-webkit-scrollbar-button \{ display: none;/)
  assert.match(css, /\.tdx-card-prompt::-webkit-scrollbar-track,[^{]*\{ background: transparent; \}/)
  assert.match(css, /@supports not selector\(::-webkit-scrollbar\) \{\s*\.tdx-card-prompt \{\s*scrollbar-width: thin;/)
  const admin = await readFile(new URL('../client/src/styles/admin.css', import.meta.url), 'utf8')
  assert.match(admin, /:is\(\.tda-page, \.tda-dialog\) ::-webkit-scrollbar-button \{ display: none;/)
  const details = await readFile(new URL('../client/src/dock/ItemDetails.jsx', import.meta.url), 'utf8')
  assert.match(details, /onScroll=\{event => setMore\(moreBelow\(event\.currentTarget\)\)\}/)
})
