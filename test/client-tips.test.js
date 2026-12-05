import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { siteOf, tipFor } from '../client/src/dock/tips.js'
import { sessionTitle } from '../client/src/session-open.js'
import zh from '../client/src/i18n/zh.js'
import en from '../client/src/i18n/en.js'
import adminZh from '../client/src/i18n/admin-zh.js'
import adminEn from '../client/src/i18n/admin-en.js'

const t = (k, p = {}) => (zh[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => p[n] ?? '')
const el = (tip, extra = {}) => ({ dataset: { tip, ...extra.data }, getAttribute: n => extra[n] ?? null })
const src = p => readFile(new URL(`../${p}`, import.meta.url), 'utf8')

test('tips say where a link goes, which conversation opens, and what × does', () => {
  assert.equal(siteOf('https://www.github.com/a/b'), 'github.com')
  assert.equal(siteOf('not a url'), '')
  assert.deepEqual(tipFor(el('link', { href: 'https://github.com/x/pull/128' }), t), { kind: 'link', text: '跳转至 github.com' })
  assert.deepEqual(tipFor(el('link', { href: 'nope' }), t), { kind: 'link', text: '打开链接' })
  const titles = id => (id === 's1' ? '修登录 bug' : null)
  assert.equal(tipFor(el('session', { data: { sessionId: 's1' } }), t, titles).text, '打开对话「修登录 bug」')
  assert.equal(tipFor(el('session', { data: { sessionId: 's9' } }), t, titles).text, '打开对话', 'no title known')
  assert.equal(tipFor(el('skip'), t).text, '跳过')
  assert.equal(tipFor(el(undefined), t), null)
  for (const k of ['tip.link', 'tip.linkNoSite', 'tip.session', 'tip.sessionNoTitle', 'tip.skip', 'card.notInterested', 'card.notInterestedLabel']) assert.ok(zh[k] && en[k], k)
  assert.equal(en['tip.skip'], 'Skip')
  assert.equal(en['card.notInterested'], 'Not interested')
})

test('conversation titles come from the client session list; unknown or untitled → null', () => {
  const sessions = { list: { getSnapshot: () => ({ byId: { a: { title: ' 周报 ' }, b: { displayTitle: 'repo' } } }) } }
  assert.equal(sessionTitle(sessions, 'a'), '周报')
  assert.equal(sessionTitle(sessions, 'b'), null, 'displayTitle may be a folder name: not used')
  assert.equal(sessionTitle(undefined, 'a'), null)
})

test('no browser title tooltips on links; links, × carry data-tip; the card stays shut while a tip shows', async () => {
  const rich = await src('client/src/dock/RichTitle.jsx')
  assert.doesNotMatch(rich, /\btitle=\{/)
  assert.match(rich, /data-tip="session"/)
  assert.match(rich, /data-tip="link"/)
  assert.match(rich, /aria-label=\{t\('dock\.openLink'/, 'screen readers keep the label')
  const item = await src('client/src/dock/SuggestionItem.jsx')
  assert.match(item, /data-tip="skip"/)
  assert.match(item, /card\.suppress\(!!tipTarget\)/)
  assert.match(item, /\{tip && !card\.open \? <ItemTip/)
  const hover = await src('client/src/ui/useHoverCard.js')
  assert.match(hover, /if \(suppressed\.current \|\| openTimer\.current !== null\) return/)
  const css = await src('client/src/styles/dock.css')
  assert.match(css, /\.tdx-card\.tdx-tip \{[^}]*pointer-events: none;/, 'same surface as the card, never takes the pointer')
})

test('"Not interested": red outline (not filled) at the card foot, scope tag with source and date on the left; Host told the reason', async () => {
  const details = await src('client/src/dock/ItemDetails.jsx')
  assert.ok(details.indexOf('tdx-card-scope') < details.indexOf("t('card.source'"), 'scope first, bottom left')
  assert.match(details, /className="tdx-not-interested" onClick=\{onNotInterested\}/)
  const css = await src('client/src/styles/dock.css')
  assert.match(css, /\.tdx-not-interested \{[^}]*border: 1px solid color-mix\(in srgb, var\(--dsw-alias-state-error-primary\)[^}]*background: transparent;[^}]*color: color-mix\(in srgb, var\(--dsw-alias-state-error-primary\)/)
  const item = await src('client/src/dock/SuggestionItem.jsx')
  assert.match(item, /reason: 'not-interested'/)
  const dock = await src('client/src/dock/Dock.jsx')
  assert.match(dock, /actions\.markSkipped\(item\.id, sessionId, info\?\.reason === 'not-interested' \? 'not-interested' : 'skip'\)/)
  const store = await src('client/src/api/feed-store.js')
  assert.match(store, /body: reason \? \{ reason \} : undefined/)
})

test('tombstones tell "skipped for now" from "not interested" (both status skipped)', async () => {
  const { tombLabel: label } = await import('../client/src/admin/format.js')
  assert.equal(label({ status: 'skipped', statusReason: null }), 'status.skippedForNow')
  assert.equal(label({ status: 'skipped', statusReason: 'not-interested' }), 'status.notInterested')
  assert.equal(label({ status: 'clicked', statusReason: null }), 'status.clicked')
  assert.equal(adminZh['status.skippedForNow'], '跳过')
  assert.equal(adminZh['status.notInterested'], '不感兴趣')
  assert.ok(adminEn['status.skippedForNow'] && adminEn['status.notInterested'])
  const tomb = await src('client/src/admin/sections/Tombstones.jsx')
  assert.match(tomb, /\{t\(tombLabel\(ev\)\)\}/)
})
