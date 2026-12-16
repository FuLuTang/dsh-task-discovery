import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  createEvent, transitionEvent, verifyEvent, recordShown, makeFeedback, applyAnchorStates, searchTombstones, tombstonesBefore,
  updateEvent, activeAnchors, validateEventInput, relatedTombstones, isValidIcon, RELATED_TOMBSTONES_UNANCHORED,
  eventKind, kindStats, discoverySkipStreak, KIND_STATS_DAYS, LIMITS,
} from '../host/core/events.js'
import { emptyLists, newWorkspaceEntry } from '../host/core/lists.js'
import { HOUR } from '../host/core/util.js'
import * as ev$ from '../host/core/events.js'

const T0 = Date.UTC(2026, 11, 4, 10)
const cfg = { listCap: 3 }

/** @returns {import('../host/core/types.js').TdEvent} */
function ev(id, over = {}) {
  return {
    id, title: `title ${id}`, prompt: 'p', channelId: 'ch_a', icon: null, anchor: null,
    createdAt: T0, verifiedAt: T0, firstShownAt: null, lastShownAt: null, shownDays: 0, status: 'active', statusReason: null, statusAt: null, ...over,
  }
}
const anchored = (ext, over = {}) => ({ title: 'PR review', prompt: 'Review PR', channelId: 'ch_a', anchor: { externalId: ext, url: 'https://x/1' }, ...over })
const stone = (id, over = {}) => ev(id, { status: 'skipped', statusAt: T0, ...over })

test('similarity, dedupeKey and expiry are gone', () => {
  for (const name of ['similarity', 'findSimilar', 'checkCreate', 'sweepExpired', 'findExpired', 'renewEvent', 'SIMILARITY_THRESHOLD']) assert.equal(ev$[name], undefined, name)
})

test('validateEventInput: shapes, http(s) links only, icons', () => {
  assert.equal(validateEventInput(null).ok, false)
  assert.equal(validateEventInput({ title: '', prompt: 'p', channelId: 'c' }).ok, false)
  assert.equal(validateEventInput({ title: 't', prompt: 'p', channelId: 'c', anchor: { externalId: '' } }).ok, false)
  for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'ftp://x', 'not a url', 5]) {
    assert.equal(validateEventInput({ title: 't', prompt: 'p', channelId: 'c', anchor: { externalId: 'e', url } }).ok, false, String(url))
  }
  assert.ok(validateEventInput({ title: 't', prompt: 'p', channelId: 'c', anchor: { externalId: 'e', url: 'HTTPS://x.y/z' } }).ok)
  for (const icon of ['mail', '📬', '🧑‍💻', 'whatever-name']) assert.ok(validateEventInput({ title: 't', prompt: 'p', channelId: 'c', icon }).ok, icon)
  for (const icon of ['', ' ', 'a\nb', 'x'.repeat(65), 3]) assert.equal(isValidIcon(icon), false, JSON.stringify(icon))
  const ok = validateEventInput({ title: ' t ', prompt: 'p', channelId: 'c', anchor: { externalId: 'e' } })
  assert.ok(ok.ok && ok.value.title === 't' && ok.value.anchor.url === null)
})

test('rule 1: full list is rejected with the current list', () => {
  const lists = { ...emptyLists(), global: ['a', 'b', 'c'] }
  const events = ['a', 'b', 'c'].map((id) => ev(id))
  const r = createEvent({ input: anchored('e1'), scope: 'global', lists, events, config: cfg, now: T0, id: 'n' })
  assert.equal(r.code, 'list-full')
  assert.deepEqual(r.list, [{ id: 'a', title: 'title a' }, { id: 'b', title: 'title b' }, { id: 'c', title: 'title c' }])
  assert.equal(createEvent({ input: anchored('e1'), scope: 'nope', lists, events, config: cfg, now: T0, id: 'n' }).code, 'unknown-scope')
})

test('rule 2: same anchor with an active event updates it in place', () => {
  const existing = ev('a', { anchor: { externalId: 'e1', url: null }, verifiedAt: T0 - HOUR, shownDays: 2 })
  const lists = { global: ['x', 'a'], workspaces: { w: newWorkspaceEntry('w') } }
  const r = createEvent({ input: anchored('e1', { title: 'New title' }), scope: 'w', lists, events: [ev('x'), existing], config: cfg, now: T0, id: 'n' })
  assert.ok(r.ok && r.updated)
  assert.equal(r.event.id, 'a')
  assert.equal(r.event.title, 'New title')
  assert.equal(r.event.anchor.url, 'https://x/1')
  assert.equal(r.event.verifiedAt, T0)
  assert.equal(r.event.shownDays, 2, 'display facts kept')
  assert.equal(r.lists, lists, 'list and position kept')
  // omitted fields keep their stored values
  const rich = ev('r', { anchor: { externalId: 'e2', url: 'https://old' }, icon: '📌', title: 'Old', prompt: 'old prompt' })
  const partial = createEvent({ input: { anchor: { externalId: 'e2' }, title: 'Newer' }, scope: 'global', lists, events: [rich], config: cfg, now: T0, id: 'n' })
  assert.ok(partial.ok && partial.updated)
  assert.deepEqual([partial.event.title, partial.event.prompt, partial.event.icon, partial.event.anchor.url, partial.event.channelId], ['Newer', 'old prompt', '📌', 'https://old', 'ch_a'])
  const cleared = createEvent({ input: { anchor: { externalId: 'e2', url: null }, icon: null }, scope: 'global', lists, events: [rich], config: cfg, now: T0, id: 'n' })
  assert.deepEqual([cleared.event.icon, cleared.event.anchor.url], [null, null], 'explicit null clears')
  assert.equal(createEvent({ input: { anchor: { externalId: 'e2', url: 'ftp://x' } }, scope: 'global', lists, events: [rich], config: cfg, now: T0, id: 'n' }).ok, false)
  // works even when the target list is full
  const full = { global: ['x', 'a', 'y'], workspaces: {} }
  assert.ok(createEvent({ input: anchored('e1'), scope: 'global', lists: full, events: [existing], config: cfg, now: T0, id: 'n' }).updated)
})

test('rule 3: create with related tombstones (anchored: all same-anchor stones)', () => {
  const events = [
    stone('s1', { anchor: { externalId: 'e1', url: null }, statusAt: T0 - 2 }),
    stone('s2', { anchor: { externalId: 'e1', url: null }, status: 'invalid', statusReason: 'anchor-closed', statusAt: T0 - 1 }),
    stone('s3', { anchor: { externalId: 'other', url: null } }),
  ]
  const r = createEvent({ input: anchored('e1'), scope: 'global', lists: emptyLists(), events, config: cfg, now: T0, id: 'ev_new', position: 0 })
  assert.ok(r.ok && !r.updated)
  assert.equal(r.event.status, 'active')
  assert.deepEqual([r.event.firstShownAt, r.event.lastShownAt, r.event.shownDays], [null, null, 0])
  assert.ok(!('expiresAt' in r.event) && !('dedupeKey' in r.event))
  assert.deepEqual(r.lists.global, ['ev_new'])
  assert.deepEqual(r.relatedTombstones, [
    { id: 's2', title: 'title s2', status: 'invalid', statusReason: 'anchor-closed', statusAt: T0 - 1 },
    { id: 's1', title: 'title s1', status: 'skipped', statusReason: null, statusAt: T0 - 2 },
  ])
})

test('rule 3: unanchored returns the newest same-channel tombstones (max 10)', () => {
  const events = Array.from({ length: 12 }, (_, i) => stone(`s${i}`, { statusAt: T0 + i }))
  events.push(stone('other', { channelId: 'ch_b', statusAt: T0 + 100 }), ev('live'))
  const r = createEvent({ input: { title: 'x', prompt: 'p', channelId: 'ch_a' }, scope: 'global', lists: emptyLists(), events, config: cfg, now: T0, id: 'n' })
  assert.equal(r.relatedTombstones.length, RELATED_TOMBSTONES_UNANCHORED)
  assert.equal(r.relatedTombstones[0].id, 's11')
  assert.ok(!r.relatedTombstones.some((t) => t.id === 'other' || t.id === 'live'))
  assert.deepEqual(relatedTombstones([], { title: 'x', prompt: 'p', channelId: 'c', icon: null, anchor: null }), [])
})

test('transitions: tombstones leave all lists, transitions are idempotent', () => {
  const lists = { global: ['a'], workspaces: { w: newWorkspaceEntry('w', { eventIds: ['b'] }) } }
  const clicked = transitionEvent({ event: ev('b'), to: 'clicked', lists, now: T0 + 5 })
  assert.ok(clicked.ok && clicked.changed)
  assert.equal(clicked.scope, 'w')
  assert.equal(clicked.event.statusAt, T0 + 5)
  assert.deepEqual(clicked.lists.workspaces.w.eventIds, [])
  for (const to of ['clicked', 'skipped']) {
    const again = transitionEvent({ event: clicked.event, to, lists: clicked.lists, now: T0 + 9 })
    assert.ok(again.ok && !again.changed)
    assert.equal(again.event.status, 'clicked', 'stored status kept')
  }
  assert.equal(transitionEvent({ event: ev('a'), to: 'invalid', reason: null, lists, now: T0 }).code, 'invalid-transition')
  assert.equal(transitionEvent({ event: ev('a'), to: 'invalid', reason: 'expired', lists, now: T0 }).code, 'invalid-transition')
  assert.equal(transitionEvent({ event: ev('a'), to: 'skipped', reason: 'closed-by-user', lists, now: T0 }).code, 'invalid-transition')
  for (const reason of ['anchor-closed', 'closed-by-agent', 'closed-by-user', 'workspace-removed']) {
    assert.equal(transitionEvent({ event: ev('a'), to: 'invalid', reason, lists, now: T0 }).event.statusReason, reason)
  }
  assert.deepEqual(makeFeedback({ event: ev('b'), kind: 'clicked', scope: 'w', workspaceId: null, now: 7 }), { at: 7, kind: 'clicked', eventId: 'b', title: 'title b', scope: 'w', workspaceId: null })
  assert.equal(makeFeedback({ event: ev('b'), kind: 'skipped', scope: null, workspaceId: 'w2', now: 7 }).scope, 'global')
})

test('display facts: once per local day', () => {
  const tz = 60
  const a = ev('a')
  const first = recordShown(a, T0, tz)
  assert.deepEqual([first.firstShownAt, first.lastShownAt, first.shownDays], [T0, T0, 1])
  assert.equal(recordShown(first, T0 + HOUR, tz), null, 'same local day: no write')
  const lateSameDay = Date.UTC(2026, 11, 4, 22, 59) // 23:59 local
  assert.equal(recordShown(first, lateSameDay, tz), null)
  const nextDay = Date.UTC(2026, 11, 4, 23, 1) // 00:01 local next day
  const second = recordShown(first, nextDay, tz)
  assert.deepEqual([second.firstShownAt, second.lastShownAt, second.shownDays], [T0, nextDay, 2])
  assert.equal(recordShown(stone('s'), T0, tz), null)
})

test('verify, update and anchor states', () => {
  assert.equal(verifyEvent(ev('a', { verifiedAt: 1 }), T0).verifiedAt, T0)
  const s = stone('s')
  assert.equal(verifyEvent(s, T0), s)
  const u = updateEvent(ev('a', { anchor: { externalId: 'x', url: null } }), { title: 'New', icon: '📌', anchorUrl: 'https://u' }, T0 + 1)
  assert.ok(u.ok)
  assert.deepEqual([u.event.title, u.event.icon, u.event.anchor.url, u.event.verifiedAt], ['New', '📌', 'https://u', T0 + 1])
  assert.equal(updateEvent(ev('a'), { anchorUrl: 'https://u' }, T0).ok, false, 'no anchor')
  assert.equal(updateEvent(ev('a', { anchor: { externalId: 'x', url: null } }), { anchorUrl: 'data:x' }, T0).ok, false)
  assert.equal(updateEvent(ev('a'), { channelId: 'x' }, T0).ok, false)
  assert.equal(updateEvent(s, { title: 'x' }, T0).code, 'not-active')

  const a = ev('a', { anchor: { externalId: 'x1', url: null } })
  const b = ev('b', { anchor: { externalId: 'x2', url: null } })
  const c = ev('c', { anchor: { externalId: 'x3', url: null } })
  const other = ev('o', { channelId: 'ch_b', anchor: { externalId: 'x1', url: null } })
  const lists = { global: ['a', 'b', 'c', 'o'], workspaces: {} }
  const r = applyAnchorStates({ events: [a, b, c, other], channelId: 'ch_a', anchors: { x1: 'closed', x2: 'open', x3: 'unknown' }, lists, now: T0 + 50 })
  assert.deepEqual(r.closed, ['a'])
  assert.deepEqual(r.verified, ['b'])
  assert.deepEqual(r.lists.global, ['b', 'c', 'o'])
  assert.equal(r.events.find((e) => e.id === 'a').statusReason, 'anchor-closed')
  assert.equal(r.events.find((e) => e.id === 'b').verifiedAt, T0 + 50)
  assert.deepEqual(activeAnchors([a, b, other], 'ch_a'), [{ externalId: 'x1', url: null }, { externalId: 'x2', url: null }])
})

test('tombstone search, paging, purge selection', () => {
  const events = [
    stone('a', { title: '回复张三', statusAt: T0 + 1 }),
    stone('b', { title: 'Merge PR', status: 'clicked', statusAt: T0 + 3, anchor: { externalId: 'gh#12', url: null } }),
    ev('c', { title: 'active one' }),
    stone('d', { title: 'Old', status: 'invalid', statusReason: 'closed-by-user', statusAt: T0 - 10 }),
  ]
  assert.deepEqual(searchTombstones(events).items.map((e) => e.id), ['b', 'a', 'd'])
  assert.deepEqual(searchTombstones(events, { q: '张三' }).items.map((e) => e.id), ['a'])
  assert.deepEqual(searchTombstones(events, { q: 'GH#12' }).items.map((e) => e.id), ['b'])
  assert.deepEqual(searchTombstones(events, { offset: 1, limit: 1 }).items.map((e) => e.id), ['a'])
  assert.deepEqual(tombstonesBefore(events, T0 + 2).sort(), ['a', 'd'])
})

test('prompt and detail: either may be null, not both; stored as given, never copied into each other', () => {
  const base = { title: 'Review the report', channelId: 'c' }
  assert.equal(validateEventInput({ ...base }).ok, false)
  assert.match(/** @type {any} */ (validateEventInput({ ...base, prompt: ' ', detail: null })).message, /prompt or detail/)
  const onlyDetail = validateEventInput({ ...base, detail: 'what it is' })
  assert.ok(onlyDetail.ok)
  assert.equal(onlyDetail.value.prompt, null)
  assert.equal(onlyDetail.value.detail, 'what it is')
  const onlyPrompt = validateEventInput({ ...base, prompt: 'do it' })
  assert.equal(onlyPrompt.value.detail, null)
  assert.equal(validateEventInput({ ...base, prompt: 'x', detail: 'y'.repeat(2001) }).ok, false)
  // An update may clear one of them, but not both.
  const ev = { id: 'e', ...onlyPrompt.value, createdAt: 0, verifiedAt: 0, firstShownAt: null, lastShownAt: null, shownDays: 0, status: 'active', statusReason: null, statusAt: null }
  const u = updateEvent(ev, { detail: 'why' }, 5)
  assert.ok(u.ok)
  assert.equal(u.event.detail, 'why')
  assert.equal(updateEvent(u.event, { prompt: null }, 6).event.prompt, null)
  assert.equal(updateEvent(ev, { prompt: null }, 6).ok, false)
})

test('kind: reminder by default and needs a channel; a discovery may have none; bad values are rejected', () => {
  const base = { title: 'T', prompt: 'p' }
  const r = validateEventInput({ ...base, channelId: 'c' })
  assert.ok(r.ok)
  assert.deepEqual([r.value.kind, r.value.shortTitle, r.value.actionLabel], ['reminder', null, null])
  assert.equal(validateEventInput({ ...base }).ok, false, 'a reminder without a channel')
  assert.equal(validateEventInput({ ...base, kind: 'reminder', channelId: null }).ok, false)
  const d = validateEventInput({ ...base, kind: 'discovery' })
  assert.ok(d.ok)
  assert.equal(d.value.channelId, null)
  assert.equal(validateEventInput({ ...base, kind: 'discovery', channelId: 'ch' }).value.channelId, 'ch', 'a discovery may still name its channel')
  assert.equal(validateEventInput({ ...base, kind: 'discovery', channelId: '' }).ok, false, 'blank is not a channel')
  assert.equal(validateEventInput({ ...base, kind: 'finding', channelId: 'c' }).ok, false)
})

test('shortTitle and actionLabel: optional, trimmed, blank is null, hard limits in characters', () => {
  const base = { title: 'T', prompt: 'p', channelId: 'c' }
  const ok = validateEventInput({ ...base, shortTitle: ' 短标题 ', actionLabel: ' 看这个 PR ' })
  assert.deepEqual([ok.value.shortTitle, ok.value.actionLabel], ['短标题', '看这个 PR'])
  const blank = validateEventInput({ ...base, shortTitle: '  ', actionLabel: null })
  assert.deepEqual([blank.value.shortTitle, blank.value.actionLabel], [null, null])
  assert.ok(validateEventInput({ ...base, shortTitle: 'x'.repeat(LIMITS.shortTitle) }).ok)
  assert.equal(validateEventInput({ ...base, shortTitle: 'x'.repeat(LIMITS.shortTitle + 1) }).ok, false)
  assert.ok(validateEventInput({ ...base, actionLabel: 'x'.repeat(LIMITS.actionLabel) }).ok)
  assert.equal(validateEventInput({ ...base, actionLabel: 'x'.repeat(LIMITS.actionLabel + 1) }).ok, false)
  assert.equal(validateEventInput({ ...base, shortTitle: 5 }).ok, false)
})

test('create stores the kind fields; the same anchor keeps them when omitted and changes them when given', () => {
  const lists = emptyLists()
  const made = createEvent({ input: { ...anchored('d:1'), channelId: undefined, kind: 'discovery', shortTitle: 'S', actionLabel: 'Open' }, scope: 'global', lists, events: [], config: cfg, now: T0, id: 'ev_d' })
  assert.ok(made.ok)
  assert.deepEqual([made.event.kind, made.event.channelId, made.event.shortTitle, made.event.actionLabel], ['discovery', null, 'S', 'Open'])
  const again = createEvent({ input: anchored('d:1', { title: 'new title', channelId: undefined }), scope: 'global', lists: made.lists, events: [made.event], config: cfg, now: T0 + 1, id: 'ev_x' })
  assert.ok(again.ok && again.updated)
  assert.deepEqual([again.event.kind, again.event.channelId, again.event.shortTitle, again.event.actionLabel], ['discovery', null, 'S', 'Open'])
  const changed = createEvent({ input: anchored('d:1', { channelId: undefined, shortTitle: null, actionLabel: 'Look' }), scope: 'global', lists: made.lists, events: [made.event], config: cfg, now: T0 + 1, id: 'ev_x' })
  assert.deepEqual([changed.event.shortTitle, changed.event.actionLabel], [null, 'Look'])
})

test('update: kind, shortTitle and actionLabel are editable; old events read as reminders', () => {
  const old = ev('old')
  assert.equal(eventKind(old), 'reminder')
  const u = updateEvent(old, { shortTitle: 'S', actionLabel: 'Go' }, 5)
  assert.ok(u.ok)
  assert.deepEqual([u.event.kind, u.event.shortTitle, u.event.actionLabel], ['reminder', 'S', 'Go'])
  assert.equal(updateEvent(u.event, { kind: 'discovery' }, 6).event.kind, 'discovery')
  const cleared = updateEvent(u.event, { shortTitle: null }, 6)
  assert.equal(cleared.event.shortTitle, null)
  assert.equal(updateEvent(u.event, { kind: 'nope' }, 6).ok, false)
  const orphan = ev('o2', { kind: 'discovery', channelId: null })
  assert.equal(updateEvent(orphan, { kind: 'reminder' }, 6).ok, false, 'a reminder needs a channel')
  assert.ok(updateEvent(orphan, { title: 'x' }, 6).ok, 'a channel-less discovery can still be edited')
})

test('tombstones of a channel-less discovery are found by the null channel', () => {
  const stones = [stone('s1', { kind: 'discovery', channelId: null, statusAt: T0 }), stone('s2', { channelId: 'ch_a', statusAt: T0 + 1 })]
  const v = validateEventInput({ title: 't', prompt: 'p', kind: 'discovery' }).value
  assert.deepEqual(relatedTombstones(stones, v).map((s) => s.id), ['s1'])
})

const DAY_MS = 86_400_000
test('kindStats: per kind over the last 14 days, from the events themselves', () => {
  const now = T0 + 20 * DAY_MS
  const inW = now - 3 * DAY_MS
  const out = now - (KIND_STATS_DAYS + 1) * DAY_MS
  const events = [
    ev('r1', { firstShownAt: inW }),
    ev('r2', { firstShownAt: out, status: 'clicked', statusAt: inW }), // shown before the window, clicked inside
    ev('r3', { firstShownAt: inW, status: 'skipped', statusAt: inW }),
    ev('r4', { firstShownAt: inW, status: 'skipped', statusReason: 'not-interested', statusAt: inW }),
    ev('r5', { firstShownAt: out, status: 'clicked', statusAt: out }),
    ev('r6', { firstShownAt: inW, status: 'invalid', statusReason: 'closed-by-agent', statusAt: inW }),
    ev('d1', { kind: 'discovery', channelId: null, firstShownAt: inW, status: 'clicked', statusAt: inW }),
    ev('d2', { kind: 'discovery', channelId: null, firstShownAt: inW, status: 'skipped', statusAt: inW }),
    ev('d3', { kind: 'discovery', channelId: null, firstShownAt: null }),
  ]
  assert.deepEqual(kindStats(events, now), {
    reminder: { shown: 4, clicked: 1, skipped: 1, notInterested: 1 },
    discovery: { shown: 2, clicked: 1, skipped: 1, notInterested: 0 },
  })
  assert.deepEqual(kindStats([], now).discovery, { shown: 0, clicked: 0, skipped: 0, notInterested: 0 })
})

test('discoverySkipStreak: consecutive skips of discoveries, newest first; a click resets; other kinds and endings are ignored', () => {
  const d = (id, status, at, over = {}) => ev(id, { kind: 'discovery', channelId: null, status, statusAt: T0 + at, ...(status === 'skipped' || status === 'clicked' ? {} : { statusReason: 'closed-by-agent' }), ...over })
  assert.equal(discoverySkipStreak([]), 0)
  assert.equal(discoverySkipStreak([ev('r', { status: 'skipped', statusAt: T0 })]), 0, 'reminders do not count')
  const evs = [d('a', 'clicked', 1), d('b', 'skipped', 2), d('c', 'skipped', 3, { statusReason: 'not-interested' }), d('x', 'invalid', 4), d('e', 'skipped', 5), ev('r', { status: 'clicked', statusAt: T0 + 6 })]
  assert.equal(discoverySkipStreak(evs), 3, 'e, c, b; then the click at 1 stops it')
  assert.equal(discoverySkipStreak([...evs, d('f', 'clicked', 7)]), 0, 'the newest is a click')
  assert.equal(discoverySkipStreak([...evs, d('g', 'skipped', 8)]), 4)
  assert.equal(discoverySkipStreak([d('a', 'skipped', 1), d('b', 'skipped', 2)]), 2, 'no click at all')
})
